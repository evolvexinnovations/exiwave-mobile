package com.exiwave.messaging;

import com.exiwave.common.config.ExiWaveProperties;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import com.exiwave.common.events.DomainEvents;
import com.exiwave.common.lifecycle.AccountDataEraser;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.contacts.RelationshipQuery;
import com.exiwave.groups.GroupMembershipQuery;
import com.exiwave.identity.Device;
import com.exiwave.identity.DeviceRepository;
import com.exiwave.identity.DeviceService;
import com.exiwave.identity.dto.DeviceDtos;
import com.exiwave.messaging.dto.MessagingDtos.*;
import com.exiwave.privacy.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.micrometer.core.instrument.MeterRegistry;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.context.event.EventListener;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.*;

/**
 * Message transport. Accepts opaque envelopes, enforces the communication policy, fans out one
 * delivery row per recipient device into a bounded, expiring queue, and reports lifecycle
 * transitions back to the sender as metadata-only receipt envelopes.
 *
 * Ordering guarantee: envelopes from one sender carry a monotonic {@code sequence}; a recipient
 * device receives a sender's envelopes in sequence order. No ordering is promised across senders.
 *
 * Idempotency: (senderId, clientMessageId) is unique; a retried send returns the original result.
 */
@Service
public class MessagingService implements AccountDataEraser {
    private static final Logger log = LoggerFactory.getLogger(MessagingService.class);
    public static final String DIRECT = "DIRECT";
    public static final String GROUP = "GROUP";
    /** Official-account announcement delivered as a real direct chat message (see official.AnnouncementChatFanOut). */
    public static final String ANNOUNCEMENT_CONTENT_TYPE = "official.announcement";
    /** Retracts a previously-delivered announcement chat message (see official.AnnouncementChatFanOut /
     * AppAdminService.deleteAnnouncement) - plaintext, matched client-side by announcementId, same spirit
     * as an ordinary user's "delete" control but for this account's deliberately-unencrypted broadcast. */
    public static final String ANNOUNCEMENT_RETRACT_CONTENT_TYPE = "official.retract";
    static final String RECEIPT = "receipt";
    /** "I read these on another device": sent to the reader's OTHER devices so their unread counts clear too. */
    static final String READ_SELF = "read-self";
    private static final Set<String> SYSTEM_CONTENT_TYPES = Set.of(RECEIPT, "group-event", READ_SELF);
    /** 11 Dec security: the "official." content types are server-written only (the official account's
     * announcement and its retraction) - the apps trust them to come from ExiWave, so no client may send one. */
    static boolean reservedForClients(String contentType) {
        return contentType != null && (SYSTEM_CONTENT_TYPES.contains(contentType) || contentType.startsWith("official."));
    }
    /**
     * Client control envelopes (the app's CONTROL_TYPES in messageStore.ts): they change an existing message or chat
     * setting rather than being a new message, so they must never raise a "New message" banner. They still get the
     * silent wake-up so a closed app applies them and acknowledges the envelope.
     */
    /** The data-only wake-up push type (ExpoPushProvider.SILENT_SYNC_TYPE): sent as shown "0", no title/body/sound. */
    static final String SILENT_SYNC_PUSH = "message.sync";
    public static final Set<String> CONTROL_CONTENT_TYPES = Set.of("reaction", "edit", "delete", "timer", "vote", "resend", "pin",
            "liveloc", "rsvp", "event-update", "keep", "chatprivacy",
            // 21 Dec (tester row 18): a chat wallpaper set "for both of you" — applied silently, with a line in the chat.
            "wallpaper",
            // 30 Dec: a linked web asks my phone for files the relay no longer has, and the phone answers (my own devices only).
            "media-request", "media-reply");
    /** Allowed from every member even where only admins can send messages (control envelopes, not messages). */
    static final Set<String> MEMBER_ACTIONS = Set.of("reaction", "vote", "rsvp", "resend");
    /** Sent to myself, these wake my OTHER devices with the silent push (a self message never pushes otherwise). */
    static final Set<String> WAKES_OWN_DEVICES = Set.of("media-request");

    private final MessagingRepositories.Envelopes envelopes;
    private final MessagingRepositories.Deliveries deliveries;
    private final DeviceRepository devices;
    private final DeviceService deviceService;
    private final CommunicationAuthorizationService authz;
    private final PolicyService policies;
    private final RelationshipQuery relationships;
    private final GroupMembershipQuery groups;
    private final RateLimiter rateLimiter;
    private final ApplicationEventPublisher events;
    private final ObjectMapper mapper;
    private final ExiWaveProperties props;
    private final Clock clock;
    private final MeterRegistry metrics;
    /** TC-258 disappearing timers (setter-injected so unit tests can build the service without it). */
    private DisappearingService.Timers timers = key -> 0;

    // Admin Console → ExiWave App → Analytics: messages per day (a count only; the server can't read them).
    private com.exiwave.appadmin.UsageStats usage;
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void setUsageStats(com.exiwave.appadmin.UsageStats usage) { this.usage = usage; }
    private void countMessage(String kind, String contentType) {
        if (usage != null && contentType != null && !contentType.equals("receipt") && !contentType.equals("key-exchange")) usage.count("messages_" + kind);
    }

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void setTimers(DisappearingService.Timers timers) { if (timers != null) this.timers = timers; }

    /** 12 Dec: re-sending unreadable group messages between members (setter-injected; absent in unit tests). */
    private GroupResendPermits resendPermits;
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void setResendPermits(GroupResendPermits resendPermits) { this.resendPermits = resendPermits; }

    /**
     * A direct message one-to-one privacy refused, but that only recovers a GROUP message: a "resend" request to a
     * fellow member, or that member's copy sent back for such a request. Never across a block.
     */
    private boolean groupRecovery(AuthenticatedUser me, SendDirectRequest req) {
        UUID other = req.recipientUserId();
        if (!groups.shareGroup(me.userId(), other) || relationships.isBlockedEitherDirection(me.userId(), other)) return false;
        if ("resend".equals(req.contentType())) {
            if (resendPermits != null) resendPermits.grant(other, me.userId());
            return true;
        }
        return !CONTROL_CONTENT_TYPES.contains(req.contentType()) && resendPermits != null && resendPermits.consume(me.userId(), other);
    }

    public MessagingService(MessagingRepositories.Envelopes envelopes, MessagingRepositories.Deliveries deliveries,
                            DeviceRepository devices, DeviceService deviceService, CommunicationAuthorizationService authz,
                            PolicyService policies, RelationshipQuery relationships, GroupMembershipQuery groups,
                            RateLimiter rateLimiter, ApplicationEventPublisher events, ObjectMapper mapper,
                            ExiWaveProperties props, Clock clock, MeterRegistry metrics) {
        this.envelopes = envelopes;
        this.deliveries = deliveries;
        this.devices = devices;
        this.deviceService = deviceService;
        this.authz = authz;
        this.policies = policies;
        this.relationships = relationships;
        this.groups = groups;
        this.rateLimiter = rateLimiter;
        this.events = events;
        this.mapper = mapper;
        this.props = props;
        this.clock = clock;
        this.metrics = metrics;
    }

    // ------------------------------------------------------------------ send

    @Transactional
    public SendResult sendDirect(AuthenticatedUser me, SendDirectRequest req) { return sendDirect(me, req, false); }

    /**
     * 5 Dec (owner: "few messages are not displaying in web and mobile"): a message reaches a device only if the
     * sender encrypted it for that device. A sender with an out-of-date device list (a phone set up a minute ago,
     * keys re-published) silently left that device with something it can't read. With {@code deviceCheck} (the
     * apps send "X-Device-Check: 1" on the first try) the send is refused with STALE_DEVICES naming whose
     * devices are missing; the app fetches fresh keys and sends again (the retry goes without the check, so one
     * broken device can never block a message). Old apps don't send the header and behave as before.
     */
    @Transactional
    public SendResult sendDirect(AuthenticatedUser me, SendDirectRequest req, boolean deviceCheck) {
        rateLimiter.check("msg:send:" + me.userId(), 600, Duration.ofMinutes(1));
        if (reservedForClients(req.contentType())) throw ApiException.badRequest("Reserved content type.");
        Optional<MessageEnvelope> existing = envelopes.findBySenderIdAndClientMessageId(me.userId(), req.clientMessageId());
        if (existing.isPresent()) return duplicate(existing.get());
        if (me.userId().equals(req.recipientUserId())) {
            if (deviceCheck) requireAllDevices(me, req.deviceCiphertexts(), List.of());
            return sendToSelf(me, req);
        }

        Decision decision = authz.authorize(me.userId(), req.recipientUserId(), Channel.MESSAGE);
        // 15 Dec (owner): the recipient blocked me → like WhatsApp, the message looks sent (one tick) and is never
        // delivered. Refusing it showed "Tap to retry", which told the sender they had been blocked.
        if (!decision.authorized() && decision.reason() == Decision.Reason.BLOCKED_BY_RECIPIENT) {
            if (deviceCheck) requireAllDevices(me, req.deviceCiphertexts(), List.of());
            return sendIntoTheVoid(me, req);
        }
        // 12 Dec: recovering an unreadable group message goes through whatever the one-to-one rules say (quietly).
        boolean recovery = !decision.authorized() && groupRecovery(me, req);
        if (!decision.authorized() && !recovery) {
            metrics.counter("exiwave.messaging.rejected", "reason", decision.reason().name()).increment();
            // details.reason lets the app explain WHICH privacy setting refused it (never a block).
            throw MessageDenial.exception(decision);
        }
        if (recovery) metrics.counter("exiwave.messaging.group_recovery", "type", "resend".equals(req.contentType()) ? "request" : "copy").increment();
        if (deviceCheck) requireAllDevices(me, req.deviceCiphertexts(), List.of(req.recipientUserId()));
        byte[] shared = decode(req.ciphertext());
        Map<UUID, byte[]> perDevice = decodeMap(req.deviceCiphertexts());
        Instant now = clock.instant();
        MessageEnvelope draft = new MessageEnvelope(me.userId(), me.deviceId(), req.clientMessageId(), DIRECT,
                req.recipientUserId(), null, req.contentType(), req.header(), shared, envelopes.nextSequence(), now, now.plus(ttl(req.ttlSeconds())));
        applyTimer(draft, timers.ttlSeconds(DisappearingService.directKey(me.userId(), req.recipientUserId())), now);
        MessageEnvelope env = envelopes.saveAndFlush(draft); // flush: the database numbers it (conv_seq) on insert
        Instant expiresAt = env.getExpiresAt();
        events.publishEvent(new DomainEvents.MessageCreated(env.getId(), DIRECT,
                DisappearingService.directKey(me.userId(), req.recipientUserId()), me.userId(), req.recipientUserId(), null,
                req.contentType(), env.getSequence(), now));

        // Recipient devices plus the sender's other devices (multi-device sync of outgoing messages).
        List<Device> targets = new ArrayList<>(devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(req.recipientUserId()));
        devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(me.userId()).stream()
                .filter(d -> !d.getId().equals(me.deviceId())).forEach(targets::add);
        int[] counts = fanOut(env, targets, perDevice, now, expiresAt, Map.of(req.recipientUserId(), !recovery && decision.notifyAllowed()), "message.new");
        metrics.counter("exiwave.messaging.accepted", "type", "direct").increment();
        countMessage("direct", req.contentType());
        return new SendResult(env.getId(), env.getClientMessageId(), env.getSequence(), now, expiresAt, counts[0], counts[1], false, env.getDisappearAt(), env.getConversationKey(), env.getConvSeq());
    }

    /**
     * A message to someone who blocked the sender: kept (so a retry is answered as a duplicate and the sender's other
     * devices show it as sent) but delivered to nobody else — no recipient device, no push, no receipt, so it stays
     * at one tick. Nothing in the response differs from a normal send.
     */
    private SendResult sendIntoTheVoid(AuthenticatedUser me, SendDirectRequest req) {
        byte[] shared = decode(req.ciphertext());
        Map<UUID, byte[]> perDevice = decodeMap(req.deviceCiphertexts());
        Instant now = clock.instant();
        Instant expiresAt = now.plus(ttl(req.ttlSeconds()));
        MessageEnvelope env = envelopes.saveAndFlush(new MessageEnvelope(me.userId(), me.deviceId(), req.clientMessageId(), DIRECT,
                req.recipientUserId(), null, req.contentType(), req.header(), shared, envelopes.nextSequence(), now, expiresAt));
        int[] counts = fanOut(env, otherDevices(me), perDevice, now, expiresAt, Map.of(), "message.new");
        metrics.counter("exiwave.messaging.rejected", "reason", "BLOCKED_SILENT").increment();
        return new SendResult(env.getId(), env.getClientMessageId(), env.getSequence(), now, expiresAt, counts[0], counts[1], false, env.getDisappearAt(), env.getConversationKey(), env.getConvSeq());
    }

    /**
     * "Message yourself": recipient == sender. No contact/privacy/blocking policy applies to yourself; the
     * envelope goes to the sender's OTHER active devices only (never back to the sending device), with no push.
     */
    private SendResult sendToSelf(AuthenticatedUser me, SendDirectRequest req) {
        byte[] shared = decode(req.ciphertext());
        Map<UUID, byte[]> perDevice = decodeMap(req.deviceCiphertexts());
        Instant now = clock.instant();
        Instant expiresAt = now.plus(ttl(req.ttlSeconds()));
        MessageEnvelope env = envelopes.saveAndFlush(new MessageEnvelope(me.userId(), me.deviceId(), req.clientMessageId(), DIRECT,
                me.userId(), null, req.contentType(), req.header(), shared, envelopes.nextSequence(), now, expiresAt));
        List<Device> targets = otherDevices(me);
        int[] counts = fanOut(env, targets, perDevice, now, expiresAt, Map.of(), "message.new");
        metrics.counter("exiwave.messaging.accepted", "type", "self").increment();
        return new SendResult(env.getId(), env.getClientMessageId(), env.getSequence(), now, expiresAt, counts[0], counts[1], false, env.getDisappearAt(), env.getConversationKey(), env.getConvSeq());
    }

    /**
     * Refuse (409 STALE_DEVICES) when an active device of a recipient — or another device of mine — has published
     * keys but got no ciphertext of its own. details.userIds = whose key lists to refresh (comma-separated).
     * Only for end-to-end sends (a request without per-device ciphertexts is left alone).
     */
    private void requireAllDevices(AuthenticatedUser me, Map<UUID, String> deviceCiphertexts, List<UUID> recipients) {
        if (deviceCiphertexts == null || deviceCiphertexts.isEmpty()) return;
        java.util.Set<UUID> stale = new java.util.LinkedHashSet<>();
        List<Device> targets = recipients.isEmpty() ? new ArrayList<>() : new ArrayList<>(devices.findActiveByUserIds(recipients));
        targets.addAll(otherDevices(me));
        for (Device d : targets) {
            boolean hasKeys = d.getIdentityKey() != null && !d.getIdentityKey().isBlank() && d.getSignedPrekey() != null && !d.getSignedPrekey().isBlank();
            if (hasKeys && !deviceCiphertexts.containsKey(d.getId())) stale.add(d.getUserId());
        }
        if (stale.isEmpty()) return;
        metrics.counter("exiwave.messaging.stale_devices").increment();
        throw new ApiException(ErrorCode.STALE_DEVICES, "Some devices were missed. Refresh their keys and send again.",
                Map.of("userIds", String.join(",", stale.stream().map(UUID::toString).toList())));
    }

    /** The caller's active devices except the one making the request. */
    private List<Device> otherDevices(AuthenticatedUser me) {
        return devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(me.userId()).stream()
                .filter(d -> !d.getId().equals(me.deviceId())).toList();
    }

    @Transactional
    public SendResult sendGroup(AuthenticatedUser me, SendGroupRequest req) { return sendGroup(me, req, false); }

    /** As {@link #sendDirect(AuthenticatedUser, SendDirectRequest, boolean)}: every member's devices must be covered. */
    @Transactional
    public SendResult sendGroup(AuthenticatedUser me, SendGroupRequest req, boolean deviceCheck) {
        rateLimiter.check("msg:send:" + me.userId(), 600, Duration.ofMinutes(1));
        if (reservedForClients(req.contentType())) throw ApiException.badRequest("Reserved content type.");
        Optional<MessageEnvelope> existing = envelopes.findBySenderIdAndClientMessageId(me.userId(), req.clientMessageId());
        if (existing.isPresent()) return duplicate(existing.get());
        // 30 Dec (owner: "in groups i am unable to react … reactions are allowed, messages are not"): in an
        // "only admins can send messages" group every member may still react, vote in a poll, answer an event and ask
        // for an unreadable message again (WhatsApp) — none of these is a new message.
        boolean memberAction = MEMBER_ACTIONS.contains(req.contentType()) && groups.isMember(req.groupId(), me.userId());
        if (!memberAction && !groups.canPost(req.groupId(), me.userId())) {
            throw new ApiException(ErrorCode.PERMISSION_DENIED, "You can't post to this group.");
        }
        List<UUID> members = groups.memberIds(req.groupId()).stream().filter(id -> !id.equals(me.userId())).toList();
        // Membership authorizes the group; blocks are still absolute in both directions.
        Set<UUID> blocked = relationships.blockedEitherDirectionAmong(me.userId(), members);
        List<UUID> recipients = members.stream().filter(m -> !blocked.contains(m)).toList();
        if (deviceCheck) requireAllDevices(me, req.deviceCiphertexts(), recipients);

        byte[] shared = decode(req.ciphertext());
        Map<UUID, byte[]> perDevice = decodeMap(req.deviceCiphertexts());
        Instant now = clock.instant();
        MessageEnvelope draft = new MessageEnvelope(me.userId(), me.deviceId(), req.clientMessageId(), GROUP,
                null, req.groupId(), req.contentType(), req.header(), shared, envelopes.nextSequence(), now, now.plus(ttl(req.ttlSeconds())));
        applyTimer(draft, timers.ttlSeconds(DisappearingService.groupKey(req.groupId())), now);
        MessageEnvelope env = envelopes.saveAndFlush(draft); // flush: the database numbers it (conv_seq) on insert
        Instant expiresAt = env.getExpiresAt();
        events.publishEvent(new DomainEvents.MessageCreated(env.getId(), GROUP,
                DisappearingService.groupKey(req.groupId()), me.userId(), null, req.groupId(),
                req.contentType(), env.getSequence(), now));

        Map<UUID, Boolean> notify = new HashMap<>();
        for (UUID r : recipients) notify.put(r, PolicyEvaluator.notifyNow(policies.snapshot(r), me.userId(), now));
        List<Device> targets = recipients.isEmpty() ? new ArrayList<>() : new ArrayList<>(devices.findActiveByUserIds(recipients));
        devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(me.userId()).stream()
                .filter(d -> !d.getId().equals(me.deviceId())).forEach(targets::add);
        Set<UUID> mentioned = mentionedRecipients(req.mentions(), req.mentionAll(), recipients, req.contentType());
        int[] counts = fanOut(env, targets, perDevice, now, expiresAt, notify, "message.new", mentioned);
        metrics.counter("exiwave.messaging.accepted", "type", "group").increment();
        countMessage("group", req.contentType());
        return new SendResult(env.getId(), env.getClientMessageId(), env.getSequence(), now, expiresAt, counts[0], counts[1], false, env.getDisappearAt(), env.getConversationKey(), env.getConvSeq());
    }

    /** Server-originated metadata envelope (receipts, group events) to every active device of a user. */
    @Transactional
    public void sendSystem(UUID toUserId, String contentType, Map<String, Object> payload, String frameType) {
        byte[] body;
        try {
            body = mapper.writeValueAsBytes(payload);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
        Instant now = clock.instant();
        Instant expiresAt = now.plus(props.messaging().queueRetention());
        MessageEnvelope env = envelopes.save(new MessageEnvelope(toUserId, toUserId, "sys:" + UUID.randomUUID(), DIRECT, toUserId, null,
                contentType, null, body, envelopes.nextSequence(), now, expiresAt));
        List<Device> targets = devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(toUserId);
        fanOut(env, targets, Map.of(), now, expiresAt, Map.of(), frameType);
    }

    /**
     * Official-account announcement (AppAdminService.postAnnouncement, 10 Dec): a real direct chat message from
     * ExiWave to one user. Not E2E - the official account has no device/keys to encrypt with, so the body is
     * server-authored plaintext JSON in the envelope's own ciphertext field, same deliberate-plaintext precedent
     * as this account's status post (see postAnnouncement's own comment). Delivered through the existing durable
     * envelope+delivery+fanOut path, so it carries the same guarantees as any other message. The mobile client
     * recognizes ANNOUNCEMENT_CONTENT_TYPE and renders it as an ordinary incoming text bubble from "ExiWave".
     */
    @Transactional
    public void sendOfficialAnnouncement(UUID announcementId, UUID toUserId, String text, Instant postedAt, String mediaUrl, String mediaType) {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("announcementId", announcementId.toString());
        payload.put("text", text);
        payload.put("sentAt", postedAt.toString());
        // 10 Dec: optional image/video - a plain public (CloudFront) URL, not an encrypted attachment; see
        // messageStore.ts's official.announcement handling and OfficialMediaBlock (no transferId/decrypt).
        if (mediaUrl != null && mediaType != null) {
            payload.put("mediaUrl", mediaUrl);
            payload.put("mediaType", mediaType);
        }
        byte[] body;
        try {
            body = mapper.writeValueAsBytes(payload);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
        Instant now = clock.instant();
        Instant expiresAt = now.plus(props.messaging().queueRetention());
        MessageEnvelope env = envelopes.save(new MessageEnvelope(com.exiwave.official.OfficialAccount.USER_ID,
                com.exiwave.official.OfficialAccount.USER_ID, "official:" + UUID.randomUUID(), DIRECT, toUserId, null,
                ANNOUNCEMENT_CONTENT_TYPE, null, body, envelopes.nextSequence(), now, expiresAt));
        List<Device> targets = devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(toUserId);
        fanOut(env, targets, Map.of(), now, expiresAt, Map.of(), "message.new");
    }

    /** AppAdminService.deleteAnnouncement → AnnouncementChatFanOut: a quiet (no "new message" banner/push)
     * retraction, same population as the original announcement send. */
    public void sendOfficialRetraction(UUID announcementId, Instant postedAt, UUID toUserId) {
        // sentAt too: announcements posted before 10 Dec's announcementId field carry only {text, sentAt}
        // in their chat copy, so the app matches those by post time instead (see messageStore.ts).
        Map<String, Object> payload = Map.of("announcementId", announcementId.toString(), "sentAt", postedAt.toString());
        byte[] body;
        try {
            body = mapper.writeValueAsBytes(payload);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
        Instant now = clock.instant();
        Instant expiresAt = now.plus(props.messaging().queueRetention());
        MessageEnvelope env = envelopes.save(new MessageEnvelope(com.exiwave.official.OfficialAccount.USER_ID,
                com.exiwave.official.OfficialAccount.USER_ID, "official-retract:" + UUID.randomUUID(), DIRECT, toUserId, null,
                ANNOUNCEMENT_RETRACT_CONTENT_TYPE, null, body, envelopes.nextSequence(), now, expiresAt));
        List<Device> targets = devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(toUserId);
        fanOut(env, targets, Map.of(), now, expiresAt, Map.of(), SILENT_SYNC_PUSH);
    }

    /** A system envelope for my own devices except the one acting (read sync between linked devices). */
    void sendToMyOtherDevices(UUID userId, UUID exceptDeviceId, String contentType, Map<String, Object> payload, String frameType) {
        List<Device> targets = devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(userId).stream()
                .filter(d -> !d.getId().equals(exceptDeviceId)).toList();
        if (targets.isEmpty()) return;
        byte[] body;
        try {
            body = mapper.writeValueAsBytes(payload);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
        Instant now = clock.instant();
        Instant expiresAt = now.plus(props.messaging().queueRetention());
        MessageEnvelope env = envelopes.save(new MessageEnvelope(userId, userId, "sys:" + UUID.randomUUID(), DIRECT, userId, null,
                contentType, null, body, envelopes.nextSequence(), now, expiresAt));
        fanOut(env, targets, Map.of(), now, expiresAt, Map.of(), frameType);
    }

    private int[] fanOut(MessageEnvelope env, List<Device> targets, Map<UUID, byte[]> perDevice, Instant now, Instant expiresAt,
                         Map<UUID, Boolean> notifyByUser, String frameType) {
        return fanOut(env, targets, perDevice, now, expiresAt, notifyByUser, frameType, Set.of());
    }

    /**
     * Group @mentions (row 127): which recipients get a "mention" push. The ids come from the sender's app next to
     * the encrypted message (the server can't read the text); only real recipients of this message count, and
     * control envelopes never mention anyone. {@code mentionAll} ("@All") mentions every recipient.
     */
    static Set<UUID> mentionedRecipients(List<UUID> mentions, Boolean mentionAll, List<UUID> recipients, String contentType) {
        if (contentType != null && CONTROL_CONTENT_TYPES.contains(contentType)) return Set.of();
        if (Boolean.TRUE.equals(mentionAll)) return new HashSet<>(recipients);
        if (mentions == null || mentions.isEmpty()) return Set.of();
        Set<UUID> out = new HashSet<>(mentions);
        out.retainAll(new HashSet<>(recipients));
        return out;
    }

    /** Push data for a chat envelope; {@code mention=1} marks an @mention of this person (shown even in a muted chat). */
    static Map<String, String> pushData(MessageEnvelope env, boolean mention) {
        Map<String, String> data = new LinkedHashMap<>();
        data.put("envelopeId", env.getId().toString());
        data.put("senderId", env.getSenderId().toString());
        data.put("conversationType", env.getConversationType());
        data.put("groupId", env.getGroupId() == null ? "" : env.getGroupId().toString());
        if (mention) data.put("mention", "1");
        return data;
    }

    private int[] fanOut(MessageEnvelope env, List<Device> targets, Map<UUID, byte[]> perDevice, Instant now, Instant expiresAt,
                         Map<UUID, Boolean> notifyByUser, String frameType, Set<UUID> mentioned) {
        int queued = 0, skipped = 0;
        int cap = props.messaging().maxPendingPerRecipientDevice();
        for (Device d : targets) {
            // 23 Dec: a device far behind (cap = exiwave.messaging.max-pending-per-recipient-device) used to have new
            // messages SILENTLY skipped. A message is never dropped now: it is queued like any other (rows still
            // expire after the queue retention), and the backlog is logged and counted so it can be looked into.
            if (deliveries.countPendingForDevice(d.getId()) >= cap) {
                metrics.counter("exiwave.messaging.queue_over_cap").increment();
                log.warn("device {} has {}+ undelivered messages; queued message {} anyway", d.getId(), cap, env.getId());
            }
            byte[] ct = perDevice.get(d.getId());
            MessageDelivery del = deliveries.save(new MessageDelivery(env.getId(), d.getUserId(), d.getId(), ct, now, expiresAt));
            queued++;
            events.publishEvent(new DomainEvents.RealtimeFrame(d.getUserId(), d.getId(), frameType, inbound(env, del)));
            boolean notify = !d.getUserId().equals(env.getSenderId()) && notifyByUser.getOrDefault(d.getUserId(), false)
                    || wakesOwnDevice(env, d);
            if (notify) {
                // deliveryId + ackToken: the phone confirms receipt straight from the push (TC-290), app open or not.
                Map<String, String> data = new LinkedHashMap<>(pushData(env, mentioned.contains(d.getUserId())));
                data.put("deliveryId", del.getId().toString());
                data.put("ackToken", deliveryAckToken(props.security().hashPepper(), del.getId()));
                events.publishEvent(new DomainEvents.PushRequested(d.getUserId(), d.getId(), pushTypeFor(env.getContentType()),
                        "msg:" + env.getId() + ":" + d.getId(), data, true, false));
            }
        }
        return new int[]{queued, skipped};
    }

    /** 30 Dec: a "media-request" from my web reaches my phone even when the app is closed (silent wake-up only). */
    static boolean wakesOwnDevice(MessageEnvelope env, Device d) {
        return env.getContentType() != null && WAKES_OWN_DEVICES.contains(env.getContentType())
                && d.getUserId().equals(env.getSenderId()) && !d.getId().equals(env.getSenderDeviceId());
    }

    /** Push type for a chat envelope: the visible "message.new", or only the silent wake-up for a control envelope. */
    static String pushTypeFor(String contentType) {
        return contentType != null && CONTROL_CONTENT_TYPES.contains(contentType)
                ? SILENT_SYNC_PUSH : "message.new";
    }

    private SendResult duplicate(MessageEnvelope e) {
        metrics.counter("exiwave.messaging.duplicate").increment();
        return new SendResult(e.getId(), e.getClientMessageId(), e.getSequence(), e.getCreatedAt(), e.getExpiresAt(), 0, 0, true, e.getDisappearAt(), e.getConversationKey(), e.getConvSeq());
    }

    /**
     * 23 Dec (Kafka realtime-fanout consumer): nudge every device that still hasn't fetched this message — the same
     * "message.new" frame the send already emitted, so a frame lost between instances (Redis publish failure, socket
     * reconnecting) still reaches the phone. The app only treats the frame as "sync now" and merges nudges that
     * arrive within 250 ms, so a repeat costs nothing. Returns how many devices were nudged.
     */
    @Transactional(readOnly = true)
    public int renudge(UUID envelopeId) {
        MessageEnvelope env = envelopes.findById(envelopeId).orElse(null);
        if (env == null) return 0; // already fetched and acknowledged by everyone (or expired)
        Instant now = clock.instant();
        if (disappeared(env, now)) return 0;
        int n = 0;
        for (MessageDelivery d : deliveries.findByEnvelopeId(envelopeId)) {
            if (d.getState() != DeliveryState.QUEUED) continue;
            events.publishEvent(new DomainEvents.RealtimeFrame(d.getRecipientUserId(), d.getRecipientDeviceId(), "message.new", inbound(env, d)));
            n++;
        }
        return n;
    }

    // ------------------------------------------------------------------ receive

    @Transactional
    public SyncResponse sync(AuthenticatedUser me, int limit) {
        int size = Math.min(Math.max(limit, 1), props.messaging().syncPageSize());
        List<MessageDelivery> pending = deliveries.findPendingForDevice(me.deviceId(), PageRequest.of(0, size + 1));
        boolean hasMore = pending.size() > size;
        List<InboundEnvelope> out = new ArrayList<>();
        Instant syncNow = clock.instant();
        for (MessageDelivery d : pending.subList(0, Math.min(size, pending.size()))) {
            // TC-258: a disappeared message is never handed out again (the retention job removes it).
            envelopes.findById(d.getEnvelopeId()).filter(e -> !disappeared(e, syncNow)).ifPresent(e -> out.add(inbound(e, d)));
        }
        deviceService.touch(me.deviceId());
        return new SyncResponse(out, hasMore);
    }

    private static final java.util.regex.Pattern CONVERSATION_KEY =
            java.util.regex.Pattern.compile("^(d:[0-9a-f-]{36}:[0-9a-f-]{36}|g:[0-9a-f-]{36})$");

    /**
     * 23 Dec: fill a gap. The app saw message numbers jump in a conversation (e.g. 41, 43) and asks for everything
     * after the last number it has. Only this device's own deliveries are returned (nothing it couldn't already
     * sync), including ones it already acknowledged — the app ignores what it already has. Never another
     * conversation's data: the caller must be one of the two people / a member of the group.
     */
    @Transactional(readOnly = true)
    public ResyncResponse resync(AuthenticatedUser me, String conversationKey, long afterSeq, int limit) {
        if (conversationKey == null || !CONVERSATION_KEY.matcher(conversationKey).matches()) throw ApiException.badRequest("Unknown conversation.");
        boolean participant = conversationKey.startsWith("d:")
                ? conversationKey.contains(me.userId().toString())
                : groups.isMember(UUID.fromString(conversationKey.substring(2)), me.userId());
        if (!participant) throw ApiException.notFound("Conversation not found.");
        int size = Math.min(Math.max(limit, 1), props.messaging().syncPageSize());
        long after = Math.max(0, afterSeq);
        List<MessageDelivery> found = deliveries.findForDeviceInConversation(me.deviceId(), conversationKey, after, PageRequest.of(0, size + 1));
        boolean hasMore = found.size() > size;
        Instant now = clock.instant();
        List<InboundEnvelope> out = new ArrayList<>();
        for (MessageDelivery d : found.subList(0, Math.min(size, found.size()))) {
            envelopes.findById(d.getEnvelopeId()).filter(e -> !disappeared(e, now)).ifPresent(e -> out.add(inbound(e, d)));
        }
        List<Long> own = envelopes.ownConvSeqs(conversationKey, me.deviceId(), after, PageRequest.of(0, 1000));
        metrics.counter("exiwave.messaging.resync", "found", out.isEmpty() ? "none" : "some").increment();
        return new ResyncResponse(out, own, envelopes.lastConvSeq(conversationKey), hasMore);
    }

    @Transactional
    public AckResponse ack(AuthenticatedUser me, AckRequest req) {
        Instant now = clock.instant();
        int applied = 0;
        Set<UUID> touched = new HashSet<>();
        List<Map<String, Object>> readHere = new ArrayList<>();
        for (Ack a : req.acks()) {
            if (a.state() == DeliveryState.EXPIRED || a.state() == DeliveryState.DROPPED || a.state() == DeliveryState.QUEUED) continue;
            Optional<MessageDelivery> od = deliveries.findByEnvelopeIdAndRecipientDeviceId(a.envelopeId(), me.deviceId());
            if (od.isEmpty()) continue;
            MessageDelivery d = od.get();
            DeliveryState before = d.getState();
            DeliveryState target = a.state();
            // Group read-receipt tracking off: READ is not collected at all for that group's messages
            // (recorded as PERSISTED so the queue still drains), so nothing can leak later.
            if (target == DeliveryState.READ) {
                MessageEnvelope ge = envelopes.findById(d.getEnvelopeId()).orElse(null);
                if (ge != null && GROUP.equals(ge.getConversationType()) && ge.getGroupId() != null && !groups.privacy(ge.getGroupId()).collectReads()) {
                    target = DeliveryState.PERSISTED;
                }
            }
            boolean advanced = d.advance(target, now);
            if (advanced) {
                deliveries.save(d);
                applied++;
                touched.add(d.getEnvelopeId());
                notifySender(d, before, now);
            }
            // Read here → my other devices stop showing it as unread. 5 Dec: also in groups that don't collect read
            // receipts (READ is stored as PERSISTED there, so "advanced" was false and ExiWave Web was never told).
            boolean readHereNow = a.state() == DeliveryState.READ && (advanced || (target == DeliveryState.PERSISTED && before == DeliveryState.PERSISTED));
            if (readHereNow) envelopes.findById(d.getEnvelopeId())
                    .filter(e -> !SYSTEM_CONTENT_TYPES.contains(e.getContentType()) && !e.getSenderId().equals(me.userId()))
                    .ifPresent(e -> readHere.add(Map.of("envelopeId", e.getId().toString(), "clientMessageId", e.getClientMessageId())));
        }
        // Read on this device → tell my other devices (phone ↔ ExiWave Web), so the chat stops showing as unread there.
        if (!readHere.isEmpty()) sendToMyOtherDevices(me.userId(), me.deviceId(), READ_SELF, Map.of("items", readHere), "message.receipt");
        if (!touched.isEmpty()) {
            List<UUID> done = envelopes.findFullyAcknowledged(touched);
            if (!done.isEmpty()) {
                // The server's record is gone as soon as nothing is waiting on it (read, or will never be).
                envelopes.deleteByIds(done);
                metrics.counter("exiwave.messaging.envelopes_deleted", "reason", "acknowledged").increment(done.size());
            }
        }
        return new AckResponse(applied);
    }

    /**
     * Receipts to the sender's devices: DELIVERED / PERSISTED on the first device, READ if allowed.
     * Direct chats: the reader's personal read-receipt setting decides. Groups additionally apply the
     * group policy (see {@link #receiptFor}); nothing is sent when the policy hides it.
     */
    private void notifySender(MessageDelivery d, DeliveryState before, Instant now) {
        MessageEnvelope env = envelopes.findById(d.getEnvelopeId()).orElse(null);
        if (env == null || SYSTEM_CONTENT_TYPES.contains(env.getContentType())) return;
        if (env.getSenderId().equals(d.getRecipientUserId())) return; // the sender's own device syncing
        boolean group = GROUP.equals(env.getConversationType()) && env.getGroupId() != null;
        GroupMembershipQuery.GroupPrivacy gp = group ? groups.privacy(env.getGroupId()) : null;
        Map<String, Object> payload = receiptFor(env, d.getRecipientUserId(), d.getState(), before, now,
                policies.snapshot(d.getRecipientUserId()).readReceiptsEnabled(), gp);
        if (payload != null) sendSystem(env.getSenderId(), RECEIPT, payload, "message.receipt");
    }

    /**
     * The receipt the sender may see for one recipient transition, or null when nothing may be sent.
     * Pure decision (package-private for tests):
     * <ul>
     *   <li>READ is downgraded to PERSISTED when the reader's personal receipts are off, or (groups) when
     *       the group does not report reads; a downgrade that changes nothing sends nothing.</li>
     *   <li>Groups with delivery information off send no per-recipient DELIVERED/PERSISTED receipts.</li>
     *   <li>Group READ receipts carry {@code at} only if the group shows read timestamps.</li>
     * </ul>
     */
    static Map<String, Object> receiptFor(MessageEnvelope env, UUID recipientId, DeliveryState state, DeliveryState before, Instant now,
                                          boolean readerAllowsReceipts, GroupMembershipQuery.GroupPrivacy group) {
        boolean isGroup = group != null;
        if (state == DeliveryState.READ && (!readerAllowsReceipts || (isGroup && !group.reportReads()))) {
            state = DeliveryState.PERSISTED;
            if (before == DeliveryState.PERSISTED) return null;
        }
        if (state == DeliveryState.DELIVERED && before != DeliveryState.QUEUED) return null;
        if (isGroup && state != DeliveryState.READ && !group.deliveryInfo()) return null;
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("envelopeId", env.getId().toString());
        payload.put("clientMessageId", env.getClientMessageId());
        payload.put("recipientId", recipientId.toString());
        payload.put("state", state.name());
        boolean timestamp = !isGroup || state != DeliveryState.READ || group.readTimestamps();
        if (timestamp) payload.put("at", now.toString());
        return payload;
    }

    // ------------------------------------------------------------------ keys

    /** Fetching someone's key bundle is a MESSAGE-channel contact attempt and is authorized as such - except between members of the same group. */
    @Transactional
    public DeviceDtos.KeyBundles keyBundles(AuthenticatedUser me, UUID userId) {
        // 13 Dec (owner: "in groups some messages don't decrypt, some don't show at all for a few members"): a group
        // message needs one key fetch per member, and the app refreshes them every minute, so 120 per 10 minutes ran
        // out within minutes in an active group. Over the limit the app skipped those members and they got
        // "Waiting for this message (E1)". New apps fetch a whole group in one request (keyBundlesMany); this limit
        // is raised for the older apps still fetching one person at a time.
        rateLimiter.check("keys:fetch:" + me.userId(), 1500, Duration.ofMinutes(10));
        return keyBundlesUnlimited(me, userId);
    }

    /** Key bundles of several people in one go (a group's members): one rate-limit hit per request, not per person. */
    @Transactional
    public DeviceDtos.KeyBundlesMany keyBundlesMany(AuthenticatedUser me, List<UUID> userIds) {
        rateLimiter.check("keys:many:" + me.userId(), 600, Duration.ofMinutes(10));
        List<DeviceDtos.KeyBundles> out = new ArrayList<>();
        List<UUID> denied = new ArrayList<>();
        for (UUID u : new java.util.LinkedHashSet<>(userIds)) {
            try { out.add(keyBundlesUnlimited(me, u)); }
            catch (ApiException e) { denied.add(u); }
        }
        if (!denied.isEmpty()) metrics.counter("exiwave.messaging.keys_denied").increment(denied.size());
        return new DeviceDtos.KeyBundlesMany(out, denied);
    }

    private DeviceDtos.KeyBundles keyBundlesUnlimited(AuthenticatedUser me, UUID userId) {
        if (userId.equals(me.userId())) {
            // My own other devices (e.g. a linked web device): the phone encrypts its sent messages to them too,
            // so they appear there. No contact authorization applies to yourself; never return the calling device.
            return deviceService.fetchKeyBundles(userId, me.deviceId());
        }
        Decision decision = authz.authorize(me.userId(), userId, Channel.MESSAGE);
        // 12 Dec (owner: "in groups still messages are not decrypting", all before 10:30 am with Time rules 10:30-22:00):
        // group messages are allowed by membership alone, but encrypting one for a member needs that member's keys,
        // and the key fetch went through the one-to-one rules (time rules, "who can message me", unknown contacts).
        // Outside those rules the sender got no keys, so the member's phone got no copy ("Waiting for this message", E1).
        // People in a group together may always fetch each other's keys; a block still stops it.
        if (!decision.authorized() && groups.shareGroup(me.userId(), userId) && !relationships.isBlockedEitherDirection(me.userId(), userId)) {
            metrics.counter("exiwave.messaging.keys_via_group").increment();
            return deviceService.fetchKeyBundles(userId);
        }
        if (!decision.authorized()) throw MessageDenial.exception(decision);
        return deviceService.fetchKeyBundles(userId);
    }

    // ------------------------------------------------------------------ maintenance

    /** Retention: expire overdue deliveries and delete envelopes nobody is waiting on. */
    @Transactional
    public int expire(int batch) {
        Instant now = clock.instant();
        List<MessageDelivery> overdue = deliveries.findExpired(now, PageRequest.of(0, batch));
        Set<UUID> envIds = new HashSet<>();
        for (MessageDelivery d : overdue) {
            d.advance(DeliveryState.EXPIRED, now);
            deliveries.save(d);
            envIds.add(d.getEnvelopeId());
        }
        if (!overdue.isEmpty()) metrics.counter("exiwave.messaging.expired").increment(overdue.size());
        List<UUID> expiredEnvelopes = envelopes.findExpiredIds(now, PageRequest.of(0, batch));
        envIds.addAll(expiredEnvelopes);
        int deleted = 0;
        if (!envIds.isEmpty()) {
            List<UUID> done = new ArrayList<>(envelopes.findFullyAcknowledged(envIds));
            done.addAll(expiredEnvelopes); // past expires_at: gone regardless of state
            if (!done.isEmpty()) deleted = envelopes.deleteByIds(new HashSet<>(done));
        }
        if (deleted > 0) metrics.counter("exiwave.messaging.envelopes_deleted", "reason", "expired").increment(deleted);
        return overdue.size() + deleted;
    }

    @EventListener
    @Transactional
    public void onDeviceReplaced(DomainEvents.DeviceReplaced e) {
        int n = deliveries.movePendingToDevice(e.oldDeviceId(), e.newDeviceId());
        if (n > 0) {
            log.info("moved {} pending deliveries from replaced device {} to {}", n, e.oldDeviceId(), e.newDeviceId());
            metrics.counter("exiwave.messaging.moved_to_new_device").increment(n);
        }
    }

    @EventListener
    @Transactional
    public void onDeviceRevoked(DomainEvents.DeviceRevoked e) {
        int n = deliveries.dropPendingForDevice(e.deviceId());
        if (n > 0) log.info("dropped {} pending deliveries for revoked device {}", n, e.deviceId());
    }

    @Override
    public String domain() { return "messaging"; }

    @Override
    public void eraseUserData(UUID userId) {
        deliveries.deleteByRecipient(userId);
        List<UUID> sent = envelopes.findIdsBySender(userId);
        if (!sent.isEmpty()) envelopes.deleteByIds(sent);
    }

    // ------------------------------------------------------------------ helpers

    private Duration ttl(Integer seconds) {
        Duration max = props.messaging().queueRetention();
        if (seconds == null) return max;
        Duration d = Duration.ofSeconds(seconds);
        return d.compareTo(max) > 0 ? max : d;
    }

    private byte[] decode(String base64) {
        byte[] b;
        try {
            b = Base64.getDecoder().decode(base64);
        } catch (IllegalArgumentException e) {
            throw ApiException.badRequest("ciphertext must be base64.");
        }
        if (b.length > props.messaging().maxEnvelopeBytes()) {
            throw new ApiException(ErrorCode.PAYLOAD_TOO_LARGE, "Message too large; send attachments through a transfer session.");
        }
        return b;
    }

    private Map<UUID, byte[]> decodeMap(Map<UUID, String> in) {
        if (in == null || in.isEmpty()) return Map.of();
        Map<UUID, byte[]> out = new HashMap<>();
        in.forEach((k, v) -> out.put(k, decode(v)));
        return out;
    }

    /** TC-258: system envelopes never disappear; a chat message disappears when the timer that applied at send time says so. */
    static void applyTimer(MessageEnvelope env, int ttlSeconds, Instant now) {
        if (ttlSeconds > 0 && !SYSTEM_CONTENT_TYPES.contains(env.getContentType())) env.disappearAt(now.plusSeconds(ttlSeconds).truncatedTo(java.time.temporal.ChronoUnit.MICROS));
    }

    static boolean disappeared(MessageEnvelope e, Instant now) {
        return e.getDisappearAt() != null && !e.getDisappearAt().isAfter(now);
    }

    // ------------------------------------------------------------------ delivery acknowledged from the push (TC-290)

    /**
     * Proof that one recipient device received the push for one delivery: HMAC(pepper, "dlv-ack:" + deliveryId).
     * It can only ever mark THAT delivery as delivered (never read, never another message), so it is safe for the
     * phone to send without its login while ExiWave is closed.
     */
    static String deliveryAckToken(String pepper, UUID deliveryId) {
        return com.exiwave.common.crypto.Hashing.hmacSha256Hex(pepper, "dlv-ack:" + deliveryId);
    }

    static boolean deliveryAckMatches(String pepper, UUID deliveryId, String token) {
        if (token == null || token.isBlank()) return false;
        return java.security.MessageDigest.isEqual(deliveryAckToken(pepper, deliveryId).getBytes(java.nio.charset.StandardCharsets.UTF_8),
                token.getBytes(java.nio.charset.StandardCharsets.UTF_8));
    }

    /**
     * The recipient's phone received the message push and its native push handler confirmed it (ExiWave may be
     * closed): QUEUED → DELIVERED, and the sender's single tick becomes two. Idempotent; a wrong token, an unknown
     * or already-advanced delivery changes nothing. Returns whether the state advanced.
     */
    @Transactional
    public boolean receivedFromPush(UUID deliveryId, String token) {
        if (!deliveryAckMatches(props.security().hashPepper(), deliveryId, token)) {
            metrics.counter("exiwave.messaging.push_ack", "outcome", "bad_token").increment();
            return false;
        }
        Optional<MessageDelivery> od = deliveries.findById(deliveryId);
        if (od.isEmpty()) return false;
        MessageDelivery d = od.get();
        MessageEnvelope env = envelopes.findById(d.getEnvelopeId()).orElse(null);
        Instant now = clock.instant();
        if (env == null || disappeared(env, now)) return false;
        DeliveryState before = d.getState();
        if (!d.advance(DeliveryState.DELIVERED, now)) return false;
        deliveries.save(d);
        notifySender(d, before, now);
        metrics.counter("exiwave.messaging.push_ack", "outcome", "delivered").increment();
        return true;
    }

    private InboundEnvelope inbound(MessageEnvelope e, MessageDelivery d) {
        byte[] ct = d.getCiphertext() != null ? d.getCiphertext() : e.getCiphertext();
        return new InboundEnvelope(d.getId(), e.getId(), e.getSenderId(), e.getSenderDeviceId(), e.getClientMessageId(),
                e.getConversationType(), e.getGroupId(), e.getContentType(), e.getHeader(),
                ct == null ? null : Base64.getEncoder().encodeToString(ct), e.getSequence(), e.getCreatedAt(), e.getExpiresAt(), d.getState(), e.getDisappearAt(),
                e.getConversationKey(), e.getConvSeq());
    }
}
