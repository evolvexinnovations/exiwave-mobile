package com.exiwave.notifications;

import com.exiwave.common.config.ExiWaveProperties;
import com.exiwave.common.events.DomainEvents;
import com.exiwave.common.lifecycle.AccountDataEraser;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.identity.Device;
import com.exiwave.identity.DeviceRepository;
import com.exiwave.identity.User;
import com.exiwave.identity.UserRepository;
import com.exiwave.notifications.push.ExpoPushProvider;
import com.exiwave.notifications.push.PushProvider;
import com.exiwave.realtime.PresenceService;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.micrometer.core.instrument.MeterRegistry;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.event.EventListener;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.*;

/**
 * Push coordination. Requests arrive as {@link DomainEvents.PushRequested} after the originating
 * transaction commits. The service applies account state, preferences, device token validity and
 * (for non-call pushes) presence, then writes an idempotent outbox row. A scheduled dispatcher
 * claims due rows with SKIP LOCKED (safe across ECS tasks), sends in batches, and records provider
 * outcomes with bounded retries. Policy (quiet hours/DND/blocks) was already decided upstream via
 * the central evaluator — this layer cannot widen it, only narrow it.
 */
@Service
public class NotificationService implements AccountDataEraser {
    private static final Logger log = LoggerFactory.getLogger(NotificationService.class);
    private static final int MAX_CLAIM = 200;

    private final NotificationRepositories.Outbox outbox;
    private final NotificationRepositories.Preferences preferences;
    private final DeviceRepository devices;
    private final UserRepository users;
    private final PresenceService presence;
    private final PushProvider provider;
    private final ObjectMapper mapper;
    private final ExiWaveProperties props;
    private final Clock clock;
    private final MeterRegistry metrics;
    private final com.exiwave.messaging.chatsettings.ChatSettingsRepositories.Settings chatSettings;
    @org.springframework.beans.factory.annotation.Autowired private com.exiwave.messaging.MessagingRepositories.Deliveries deliveries;
    @org.springframework.beans.factory.annotation.Autowired private com.exiwave.groups.GroupRepositories.Groups groups;

    public NotificationService(NotificationRepositories.Outbox outbox, NotificationRepositories.Preferences preferences,
                               DeviceRepository devices, UserRepository users, PresenceService presence, PushProvider provider,
                               ObjectMapper mapper, ExiWaveProperties props, Clock clock, MeterRegistry metrics,
                               com.exiwave.messaging.chatsettings.ChatSettingsRepositories.Settings chatSettings) {
        this.chatSettings = chatSettings;
        this.outbox = outbox;
        this.preferences = preferences;
        this.devices = devices;
        this.users = users;
        this.presence = presence;
        this.provider = provider;
        this.mapper = mapper;
        this.props = props;
        this.clock = clock;
        this.metrics = metrics;
    }

    // ------------------------------------------------------------------ enqueue

    // Runs on the background pool, not on the request thread: during AFTER_COMMIT the request still holds its DB
    // connection, so a REQUIRES_NEW here needed a second one at the same time. With more concurrent senders than half
    // the pool (10 in production), every sender waited for a connection and failed after 5 s (load test: 30 senders →
    // 65 % HTTP 500). On the pool thread this takes exactly one connection.
    @org.springframework.scheduling.annotation.Async("backgroundExecutor")
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void onPushRequested(DomainEvents.PushRequested e) {
        enqueue(e);
        // 30 Dec (owner: "when i initiate any call … the opposite person is receiving call very late"): a call push
        // waited for the next 2-second dispatch round; it now goes out as soon as it's saved (this background thread).
        if (e.type() != null && e.type().startsWith("call.")) {
            if (org.springframework.transaction.support.TransactionSynchronizationManager.isSynchronizationActive()) {
                org.springframework.transaction.support.TransactionSynchronizationManager.registerSynchronization(
                        new org.springframework.transaction.support.TransactionSynchronization() {
                            @Override public void afterCommit() { dispatchCallsNow(); }
                        });
            } else {
                dispatchCallsNow(); // no surrounding transaction: the push row is already saved
            }
        }
    }

    @org.springframework.beans.factory.annotation.Autowired(required = false) @org.springframework.context.annotation.Lazy
    private NotificationService self;

    /** Runs one dispatch round now (through the proxy, in a NEW transaction: this runs right after another one committed,
     *  whose resources are still bound - joining it would never write). Safe beside the scheduled round: rows are claimed
     *  with FOR UPDATE SKIP LOCKED. */
    void dispatchCallsNow() {
        try {
            if (self != null) self.dispatchBatchInNewTransaction();
        } catch (RuntimeException ex) {
            log.warn("immediate call push dispatch failed: {}", ex.getClass().getSimpleName());
        }
    }

    /**
     * 23 Dec: the push decision + push_outbox write, callable inside someone else's transaction — the Kafka
     * push-dispatch consumer marks the event processed and writes the push in ONE transaction. Safe to run twice
     * for the same push (inline after-commit path and the Kafka path): push_outbox.dedupe_key is unique.
     */
    @Transactional
    public void enqueue(DomainEvents.PushRequested e) {
        if (!users.findById(e.userId()).map(User::isActive).orElse(false)) return;
        NotificationPreference pref = preferences.findById(e.userId()).orElseGet(() -> new NotificationPreference(e.userId()));
        if (!pref.allows(e.type())) {
            metrics.counter("exiwave.push.skipped", "reason", "preference").increment();
            return;
        }
        List<Device> targets = e.onlyDeviceId() != null
                ? devices.findById(e.onlyDeviceId()).filter(Device::isActive).map(List::of).orElse(List.of())
                : devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(e.userId());
        Instant now = clock.instant();
        // A muted chat gets no banner, but still a silent wake-up: the phone fetches the message, so the
        // sender sees "delivered", and the app can still alert for an @mention or a reply to you.
        // An @mention of this person still rings in a muted group (WhatsApp).
        boolean muted = !(e.data() != null && "1".equals(e.data().get("mention"))) && mutedChat(e, now);
        // 23 Dec (Groups / Circle settings → Notifications): group and circle chat messages switched off still wake the
        // phone silently (the message arrives), they just don't ring.
        boolean groupMsg = "message.new".equals(e.type()) && e.data() != null && e.data().get("groupId") != null && !e.data().get("groupId").isBlank();
        boolean circleChat = groupMsg && circleChat(e.data().get("groupId"));
        if (!muted && groupMsg) {
            if (!pref.allowsGroupMessage(circleChat, "1".equals(e.data().get("mention")))) {
                muted = true;
                metrics.counter("exiwave.push.skipped", "reason", circleChat ? "circle-setting" : "group-setting").increment();
            }
        }
        if (muted) metrics.counter("exiwave.push.skipped", "reason", "muted").increment();
        final DomainEvents.PushRequested p = muted
                ? new DomainEvents.PushRequested(e.userId(), e.onlyDeviceId(), ExpoPushProvider.SILENT_SYNC_TYPE, e.dedupeKey(), e.data(), e.highPriority(), e.bypassQuietHours())
                : e;
        for (Device d : targets) {
            if (!d.hasUsablePushToken()) continue;
            String type = typeForDevice(p.type(), () -> presence.isDeviceOnline(d.getId()));
            if (type == null) {
                metrics.counter("exiwave.push.skipped", "reason", "online").increment();
                continue;
            }
            if (!type.equals(p.type())) metrics.counter("exiwave.push.downgraded", "reason", "online").increment();
            // 11 Dec (owner): one notification per chat with a count, and the chat's name when the person allows it.
            Map<String, String> data0 = "message.new".equals(type) ? chatPushData(p.data(), d.getId(), pref)
                    : CALLER_NAMED.contains(type) ? callPushData(p.data(), pref)
                    // 23 Dec (Channels settings): Notification Preview off = no post text in the push.
                    : "channel.post".equals(type) && !pref.isChannelPreview() && p.data() != null ? withoutPreview(p.data()) : p.data();
            // 29 Dec (two-phone test): a phone counted as online (its socket hadn't timed out yet) right after the app
            // went to the background got only the silent wake-up, and nothing showed until ExiWave was opened again.
            // Mark that case, so the phone can show the banner itself when ExiWave isn't on screen (a muted chat's
            // wake-up is NOT marked and stays silent).
            Map<String, String> data = data0;
            if (!type.equals(p.type()) && ExpoPushProvider.SILENT_SYNC_TYPE.equals(type) && data0 != null) {
                data = new java.util.HashMap<>(data0); data.put("fallback", "1");
            }
            // 23 Dec: the space's own tone + vibration (an Android channel the app made).
            String ch = spaceChannel(type, groupMsg, circleChat, pref);
            if (ch != null && data != null) { data = new java.util.HashMap<>(data); data.put("androidChannel", ch); }
            String dedupe = p.dedupeKey() + ":" + d.getId();
            if (dedupe.length() > 128) dedupe = dedupe.substring(0, 128);
            if (outbox.existsByDedupeKey(dedupe)) continue;
            try {
                outbox.save(new PushOutbox(p.userId(), d.getId(), type, dedupe, writeData(data), p.highPriority(), now));
                metrics.counter("exiwave.push.enqueued", "type", type).increment();
            } catch (DataIntegrityViolationException dup) {
                metrics.counter("exiwave.push.skipped", "reason", "duplicate").increment();
            }
        }
    }

    /**
     * 11 Dec (owner: "when there are multiple messages it should show the count instead of showering
     * notifications"): a closed-app message push carries
     * <ul>
     *   <li>{@code unread} - how many messages in this chat this phone hasn't fetched yet (so the banner can say
     *       "3 new messages"; ExpoPushProvider also gives every push of one chat the same Android tag, so each
     *       new one replaces the last instead of stacking), and</li>
     *   <li>{@code chatName} - the group's name, or the sender's ExiWave profile name, unless the person chose
     *       "Nothing" for notification previews. Never any message text: the server can't read it.</li>
     * </ul>
     */
    Map<String, String> chatPushData(Map<String, String> in, UUID deviceId, NotificationPreference pref) {
        Map<String, String> out = new LinkedHashMap<>(in == null ? Map.of() : in);
        try {
            boolean group = "GROUP".equals(out.get("conversationType")) && !out.getOrDefault("groupId", "").isBlank();
            long unread = group
                    ? deliveries.countPendingInGroup(deviceId, UUID.fromString(out.get("groupId")), CONTROL_TYPES)
                    : out.getOrDefault("senderId", "").isBlank() ? 1 : deliveries.countPendingFromSender(deviceId, UUID.fromString(out.get("senderId")), CONTROL_TYPES);
            out.put("unread", String.valueOf(Math.max(1, Math.min(999, unread))));
            if (pref.showsChatName()) {
                String name = group
                        ? groups.findById(UUID.fromString(out.get("groupId"))).map(com.exiwave.groups.GroupChat::getName).orElse("")
                        : users.findById(UUID.fromString(out.get("senderId"))).map(User::getDisplayName).orElse("");
                if (name != null && !name.isBlank()) out.put("chatName", name.length() > 60 ? name.substring(0, 60) : name);
            }
        } catch (RuntimeException e) {
            metrics.counter("exiwave.push.chatdata_failed").increment();
        }
        return out;
    }

    /** Call pushes whose banner can name the caller. */
    static final Set<String> CALLER_NAMED = Set.of("call.incoming", "call.missed");

    /**
     * 18 Dec (owner: the call banner said "Someone is calling you" instead of the name): a call push carries
     * {@code callerName} — the caller's ExiWave profile name — unless the person chose "Nothing" for notification
     * previews. (The phone puts its own saved contact name on the call screen when it can.)
     */
    Map<String, String> callPushData(Map<String, String> in, NotificationPreference pref) {
        Map<String, String> out = new LinkedHashMap<>(in == null ? Map.of() : in);
        try {
            String caller = out.getOrDefault("callerId", "");
            if (pref.showsChatName() && !caller.isBlank()) {
                String name = users.findById(UUID.fromString(caller)).map(User::getDisplayName).orElse("");
                if (name != null && !name.isBlank()) out.put("callerName", name.length() > 60 ? name.substring(0, 60) : name);
            }
        } catch (RuntimeException e) {
            metrics.counter("exiwave.push.calldata_failed").increment();
        }
        return out;
    }

    private static final java.util.List<String> CONTROL_TYPES = java.util.List.copyOf(com.exiwave.messaging.MessagingService.CONTROL_CONTENT_TYPES);

    /** Pushed even to a device with an open socket: "customer waiting" and business notices have no realtime frame of their own. */
    /**
     * 30 Dec (owner: "in circles and channels i am not getting notification"): these have no chat message behind them
     * for the app to notify from, so a phone that only LOOKS online (app just backgrounded, socket not yet closed) got
     * nothing at all. They are pushed whether or not the device is online.
     */
    private static final Set<String> PUSHED_WHILE_ONLINE = Set.of("business.handoff", "connect.notify",
            "channel.post", "channel.status", "circle.announcement", "circle.item-created", "circle.added", "circle.invite",
            /* 30 Dec (tester row 33) */ "channel.join-request", "channel.join-approved",
            /* 30 Dec (owner): admin invites, ownership */ "channel.admin-invite", "channel.admin-accepted", "channel.ownership");

    /**
     * What to queue for one device, given the (already mute-adjusted) push type; null = nothing.
     * <ul>
     *   <li>Calls always push, so the OS can show the call UI even when the socket is dormant in the background.</li>
     *   <li>An offline device gets the push as requested.</li>
     *   <li>A device the server thinks is online already received the realtime frame, so it gets no banner. But a phone
     *       whose app was just backgrounded keeps looking online (socket/presence TTL) while the OS has frozen the app,
     *       so the frame was never handled: a chat message still gets the silent {@code message.sync} wake-up (data only,
     *       shown "0"), which makes the app sync, acknowledge and turn the sender's tick into "delivered".</li>
     *   <li>Anything else is skipped for an online device.</li>
     * </ul>
     * {@code online} is only asked when it matters (it is a presence lookup).
     */
    static String typeForDevice(String type, java.util.function.BooleanSupplier online) {
        if (type.startsWith("call.") || PUSHED_WHILE_ONLINE.contains(type)) return type;
        if (!online.getAsBoolean()) return type;
        return type.startsWith("message.") ? ExpoPushProvider.SILENT_SYNC_TYPE : null;
    }

    /**
     * The person muted this chat (8 hours / 1 week / always) in the app: no message push for it. With the app
     * closed Android shows our push without asking the app, so the mute has to be applied here.
     */
    boolean mutedChat(DomainEvents.PushRequested e, Instant now) {
        String key = chatKeyOf(e.type(), e.data());
        if (key == null) return false;
        return chatSettings.findById(new com.exiwave.messaging.chatsettings.ChatSetting.Key(e.userId(), key))
                .map(s -> isMuted(s.getMutedUntil(), now.toEpochMilli())).orElse(false);
    }

    /** The chat a message push belongs to, in the app's chat-settings key format, or null. */
    static String chatKeyOf(String type, Map<String, String> data) {
        if (!"message.new".equals(type) || data == null) return null;
        String group = data.get("groupId");
        if ("GROUP".equals(data.get("conversationType")) && group != null && !group.isBlank()) return ("group:" + group).toLowerCase(java.util.Locale.ROOT);
        String sender = data.get("senderId");
        return sender == null || sender.isBlank() ? null : ("direct:" + sender).toLowerCase(java.util.Locale.ROOT);
    }

    /** mutedUntil: epoch ms, -1 = always, null/0 = not muted. */
    static boolean isMuted(Long mutedUntil, long nowMs) {
        return mutedUntil != null && (mutedUntil == -1L || mutedUntil > nowMs);
    }

    // ------------------------------------------------------------------ dispatch

    @Scheduled(fixedDelayString = "${exiwave.push.dispatch-interval:PT2S}", initialDelayString = "${exiwave.push.dispatch-initial-delay:PT10S}")
    public void dispatch() {
        try {
            dispatchBatch();
        } catch (RuntimeException e) {
            log.error("push dispatch failed", e);
        }
    }

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public int dispatchBatchInNewTransaction() { return dispatchBatch(); }

    @Transactional
    public int dispatchBatch() {
        Instant now = clock.instant();
        List<PushOutbox> due = outbox.claimDue(now, Math.min(MAX_CLAIM, props.push().batchSize()));
        if (due.isEmpty()) return 0;
        Map<UUID, Device> deviceById = new HashMap<>();
        devices.findAllById(due.stream().map(PushOutbox::getDeviceId).collect(java.util.stream.Collectors.toSet()))
                .forEach(d -> deviceById.put(d.getId(), d));
        List<PushProvider.PushMessage> batch = new ArrayList<>();
        Map<String, PushOutbox> byId = new HashMap<>();
        for (PushOutbox o : due) {
            Device d = deviceById.get(o.getDeviceId());
            if (d == null || !d.isActive() || !d.hasUsablePushToken()) {
                o.dropped("no_usable_token");
                outbox.save(o);
                continue;
            }
            byId.put(o.getId().toString(), o);
            batch.add(new PushProvider.PushMessage(o.getId().toString(), d.getPushToken(), o.getType(), readData(o.getDataJson()), o.isHighPriority()));
        }
        if (batch.isEmpty()) return due.size();
        for (PushProvider.PushResult r : provider.send(batch)) {
            PushOutbox o = byId.get(r.outboxId());
            if (o == null) continue;
            switch (r.outcome()) {
                case ACCEPTED -> { o.sent(r.ticket(), now); metrics.counter("exiwave.push.result", "outcome", "accepted").increment(); }
                case INVALID_TOKEN -> {
                    o.dropped(r.error());
                    Device d = deviceById.get(o.getDeviceId());
                    if (d != null) { d.markPushTokenInvalid(now); devices.save(d); }
                    metrics.counter("exiwave.push.result", "outcome", "invalid_token").increment();
                }
                case PERMANENT_FAILURE -> { o.failed(r.error()); metrics.counter("exiwave.push.result", "outcome", "permanent_failure").increment(); }
                case RETRYABLE_FAILURE -> {
                    if (o.getAttempts() + 1 >= props.push().maxAttempts()) {
                        o.failed(r.error());
                        metrics.counter("exiwave.push.result", "outcome", "exhausted").increment();
                    } else {
                        o.retryLater(r.error(), now.plus(backoff(o.getAttempts() + 1)));
                        metrics.counter("exiwave.push.result", "outcome", "retry").increment();
                    }
                }
            }
            outbox.save(o);
        }
        return due.size();
    }

    // ------------------------------------------------------------------ receipts (28 Dec)

    /** A receipt is fetched this long after sending (usually ready within seconds; Expo keeps them for 24 h). */
    static final Duration RECEIPT_AFTER = Duration.ofMinutes(1);
    /** No receipt this long after sending: recorded as "none" (Expo/FCM never reported back). */
    static final Duration RECEIPT_GIVE_UP = Duration.ofMinutes(30);

    @Scheduled(fixedDelayString = "PT60S", initialDelayString = "PT45S")
    public void checkReceipts() {
        try {
            checkReceiptsBatch();
        } catch (RuntimeException e) {
            log.error("push receipt check failed", e);
        }
    }

    /**
     * 28 Dec (owner: push notifications not working properly on the phone). Expo's "ok" ticket only means Expo took
     * the push; whether FCM/APNs accepted it is in the receipt, which nothing asked for. Errors are now recorded per
     * push (and logged), and DeviceNotRegistered stops pushes to that token until the app registers a new one.
     */
    @Transactional
    public int checkReceiptsBatch() {
        Instant now = clock.instant();
        List<PushOutbox> due = outbox.claimReceiptDue(now.minus(RECEIPT_AFTER), 500);
        if (due.isEmpty()) return 0;
        Map<String, PushProvider.Receipt> got = provider.receipts(due.stream().map(PushOutbox::getProviderTicket).toList());
        Set<UUID> unregistered = new HashSet<>();
        for (PushOutbox o : due) {
            PushProvider.Receipt r = got.get(o.getProviderTicket());
            if (r == null) {
                // Not ready yet; after RECEIPT_GIVE_UP it never will be.
                if (o.getSentAt() != null && o.getSentAt().isBefore(now.minus(RECEIPT_GIVE_UP))) {
                    o.receipt("none", null, now);
                    metrics.counter("exiwave.push.receipt", "status", "none").increment();
                    outbox.save(o);
                }
                continue;
            }
            o.receipt(r.status(), r.error(), now);
            metrics.counter("exiwave.push.receipt", "status", r.status(), "error", r.error() == null ? "" : r.error()).increment();
            if ("error".equals(r.status())) {
                log.warn("push not delivered by provider: type={} device={} error={}", o.getType(), o.getDeviceId(), r.error());
                if ("DeviceNotRegistered".equals(r.error())) unregistered.add(o.getDeviceId());
            }
            outbox.save(o);
        }
        for (Device d : devices.findAllById(unregistered)) { d.markPushTokenInvalid(now); devices.save(d); }
        return due.size();
    }

    // ------------------------------------------------------------------ push log (28 Dec)

    /** One of my recent pushes: what was sent, to which of my devices, and what became of it. Never the payload. */
    public record PushLogEntry(String type, UUID deviceId, String state, String error, int attempts, Instant createdAt, Instant sentAt,
                               String receipt, String receiptError) {}

    @Transactional(readOnly = true)
    public List<PushLogEntry> pushLog(AuthenticatedUser me) {
        return outbox.findTop100ByUserIdOrderByCreatedAtDesc(me.userId()).stream()
                .map(o -> new PushLogEntry(o.getType(), o.getDeviceId(), o.getState(), o.getLastError(), o.getAttempts(), o.getCreatedAt(), o.getSentAt(),
                        o.getReceiptStatus(), o.getReceiptError()))
                .toList();
    }

    static Duration backoff(int attempt) {
        long seconds = Math.min(600, (long) Math.pow(2, attempt) * 5);
        return Duration.ofSeconds(seconds);
    }

    @org.springframework.beans.factory.annotation.Autowired private org.springframework.jdbc.core.JdbcTemplate jdbc;

    static String spaceChannel(String type, boolean groupMsg, boolean circleChat, NotificationPreference pref) {
        if ("message.new".equals(type) && groupMsg) return circleChat ? pref.getCircleChannel() : pref.getGroupChannel();
        if (type.startsWith("circle.")) return pref.getCircleChannel();
        if (type.startsWith("group.")) return pref.getGroupChannel();
        if (type.startsWith("channel.")) return pref.getChannelChannel();
        return null;
    }

    static Map<String, String> withoutPreview(Map<String, String> d) {
        Map<String, String> m = new java.util.HashMap<>(d);
        m.remove("preview");
        return m;
    }

    /**
     * A circle's own chat (its announcement group). Groups added to a circle stay groups — they're listed on the Groups
     * tab, so the Groups settings apply to them (same split as the app).
     */
    boolean circleChat(String groupId) {
        try {
            UUID g = UUID.fromString(groupId);
            Boolean b = jdbc.queryForObject("select exists(select 1 from circle where announcement_group_id = ? and deleted_at is null)", Boolean.class, g);
            return Boolean.TRUE.equals(b);
        } catch (RuntimeException ex) {
            return false;
        }
    }

    // ------------------------------------------------------------------ preferences

    public record PreferenceView(boolean messages, boolean calls, boolean groups, boolean status, boolean circles, boolean reminders, boolean security, String previewLevel,
                                 boolean circleMessages, boolean circleMentions, boolean circleAnnouncements, boolean circleInvites, boolean channels,
                                 boolean channelPreview, String groupChannel, String circleChannel, String channelChannel) {}
    public record UpdatePreferences(Boolean messages, Boolean calls, Boolean groups, Boolean status, Boolean circles, Boolean reminders, Boolean security, String previewLevel,
                                    Boolean circleMessages, Boolean circleMentions, Boolean circleAnnouncements, Boolean circleInvites, Boolean channels,
                                    Boolean channelPreview, String groupChannel, String circleChannel, String channelChannel) {
        public UpdatePreferences(Boolean messages, Boolean calls, Boolean groups, Boolean status, Boolean circles, Boolean reminders, Boolean security, String previewLevel) {
            this(messages, calls, groups, status, circles, reminders, security, previewLevel, null, null, null, null, null, null, null, null, null);
        }
    }

    @Transactional(readOnly = true)
    public PreferenceView preferences(AuthenticatedUser me) {
        return view(preferences.findById(me.userId()).orElseGet(() -> new NotificationPreference(me.userId())));
    }

    @Transactional
    public PreferenceView updatePreferences(AuthenticatedUser me, UpdatePreferences req) {
        NotificationPreference p = preferences.findById(me.userId()).orElseGet(() -> new NotificationPreference(me.userId()));
        p.apply(req.messages(), req.calls(), req.groups(), req.status(), req.circles(), req.reminders(), req.security());
        p.setPreviewLevel(req.previewLevel());
        p.applyMore(req.circleMessages(), req.circleMentions(), req.circleAnnouncements(), req.circleInvites(), req.channels());
        p.setChannelPreview(req.channelPreview());
        p.setSpaceChannels(req.groupChannel(), req.circleChannel(), req.channelChannel());
        return view(preferences.save(p));
    }

    private static PreferenceView view(NotificationPreference p) {
        return new PreferenceView(p.isMessages(), p.isCalls(), p.isGroups(), p.isStatus(), p.isCircles(), p.isReminders(), p.isSecurity(), p.getPreviewLevel(),
                p.isCircleMessages(), p.isCircleMentions(), p.isCircleAnnouncements(), p.isCircleInvites(), p.isChannels(), p.isChannelPreview(),
                p.getGroupChannel(), p.getCircleChannel(), p.getChannelChannel());
    }

    // ------------------------------------------------------------------ maintenance

    @EventListener
    @Transactional
    public void onDeviceRevoked(DomainEvents.DeviceRevoked e) {
        outbox.dropPendingForDevice(e.deviceId());
    }

    @Transactional
    public int purgeOld(Duration keep) {
        return outbox.deleteOlderThan(clock.instant().minus(keep));
    }

    @Override
    public String domain() { return "notifications"; }

    @Override
    public void eraseUserData(UUID userId) {
        outbox.deleteByUserId(userId);
        preferences.deleteById(userId);
    }

    private String writeData(Map<String, String> data) {
        try {
            return mapper.writeValueAsString(data == null ? Map.of() : data);
        } catch (Exception e) {
            return "{}";
        }
    }

    private Map<String, String> readData(String json) {
        try {
            return mapper.readValue(json, new TypeReference<Map<String, String>>() {});
        } catch (Exception e) {
            return Map.of();
        }
    }
}
