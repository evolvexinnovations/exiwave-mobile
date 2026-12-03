package com.exiwave.messaging.scheduled;

import com.exiwave.common.audit.AuditService;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.lifecycle.AccountDataEraser;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.contacts.RelationshipQuery;
import com.exiwave.groups.GroupMembershipQuery;
import com.exiwave.identity.Device;
import com.exiwave.identity.DeviceRepository;
import com.exiwave.identity.UserService;
import com.exiwave.messaging.MessagingService;
import com.exiwave.messaging.dto.MessagingDtos.SendDirectRequest;
import com.exiwave.messaging.dto.MessagingDtos.SendGroupRequest;
import com.exiwave.messaging.dto.MessagingDtos.SendResult;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.*;

/**
 * Scheduled messages (3 Dec, owner).
 *
 * <p>The sender's phone builds the same encrypted request as a normal send (one copy per device, the message's own
 * time set to the scheduled time) and hands it over with {@code sendAt}. The server cannot read it; at {@code sendAt}
 * it replays the request through {@link MessagingService} as the sender's device, so every rule of a normal send
 * applies then (blocks, group membership, "who can message me", rate limits, disappearing timer).
 *
 * <p>If, by then, a recipient (or a group member) has a device the message wasn't encrypted for, it is not sent —
 * a copy nobody can read there is worse than a short delay. It becomes {@code NEEDS_PHONE}; the sender's phone sees
 * that and sends it itself (re-encrypted for the current devices). Other refusals become {@code FAILED} with the reason.
 */
@Service
public class ScheduledMessageService implements AccountDataEraser {
    private static final Logger log = LoggerFactory.getLogger(ScheduledMessageService.class);
    static final Duration MIN_AHEAD = Duration.ofMinutes(1);
    static final Duration MAX_AHEAD = Duration.ofDays(30);
    static final int MAX_PENDING = 100;
    static final int MAX_REQUEST_CHARS = 2_000_000;

    private final ScheduledMessageRepository repo;
    private final MessagingService messaging;
    private final DeviceRepository devices;
    private final GroupMembershipQuery groups;
    private final RelationshipQuery relationships;
    private final UserService users;
    private final ObjectMapper json;
    private final RateLimiter rateLimiter;
    private final AuditService audit;
    private final TransactionTemplate tx;
    private final Clock clock;

    public ScheduledMessageService(ScheduledMessageRepository repo, MessagingService messaging, DeviceRepository devices,
                                   GroupMembershipQuery groups, RelationshipQuery relationships, UserService users, ObjectMapper json,
                                   RateLimiter rateLimiter, AuditService audit, PlatformTransactionManager txm, Clock clock) {
        this.repo = repo; this.messaging = messaging; this.devices = devices; this.groups = groups; this.relationships = relationships;
        this.users = users; this.json = json; this.rateLimiter = rateLimiter; this.audit = audit; this.tx = new TransactionTemplate(txm); this.clock = clock;
    }

    /** Exactly one of {@code direct} / {@code group}. */
    public record ScheduleRequest(@NotNull Instant sendAt, @Valid SendDirectRequest direct, @Valid SendGroupRequest group) {}
    public record Reschedule(@NotNull Instant sendAt) {}
    public record ScheduledView(UUID id, String kind, UUID targetId, String clientMessageId, Instant sendAt, String status,
                                String failureReason, UUID envelopeId, Instant sentAt, Instant createdAt, boolean fromThisDevice) {}

    // ---------------------------------------------------------------- sender API

    @Transactional
    public ScheduledView schedule(AuthenticatedUser me, ScheduleRequest req) {
        rateLimiter.check("msg:schedule:" + me.userId(), 60, Duration.ofHours(1));
        if ((req.direct() == null) == (req.group() == null)) throw ApiException.badRequest("Send either a direct or a group message.");
        checkWhen(req.sendAt());
        String cid = req.direct() != null ? req.direct().clientMessageId() : req.group().clientMessageId();
        Optional<ScheduledMessage> same = repo.findBySenderIdAndClientMessageId(me.userId(), cid);
        if (same.isPresent()) return view(same.get(), me);   // the phone retried: same schedule
        if (repo.countPending(me.userId()) >= MAX_PENDING) throw ApiException.invalidState("You can have up to " + MAX_PENDING + " scheduled messages.");
        if (req.group() != null && !groups.canPost(req.group().groupId(), me.userId())) throw ApiException.forbidden("You can't post to this group.");
        String body;
        try { body = json.writeValueAsString(req.direct() != null ? req.direct() : req.group()); }
        catch (JsonProcessingException e) { throw ApiException.badRequest("Bad message."); }
        if (body.length() > MAX_REQUEST_CHARS) throw ApiException.badRequest("This message is too large to schedule.");
        ScheduledMessage s = new ScheduledMessage(me.userId(), me.deviceId(), req.direct() != null ? "DIRECT" : "GROUP",
                req.direct() != null ? req.direct().recipientUserId() : req.group().groupId(), cid, body, req.sendAt(), clock.instant());
        List<UUID> targets = req.direct() != null ? List.of(req.direct().recipientUserId())
                : groups.memberIds(req.group().groupId()).stream().filter(m -> !m.equals(me.userId())).toList();
        try { s.setKeySnapshot(json.writeValueAsString(keyVersions(targets))); } catch (JsonProcessingException e) { s.setKeySnapshot("{}"); }
        s = repo.save(s);
        audit.success(me.userId(), me.deviceId(), "MESSAGE_SCHEDULED", "scheduled_message", s.getId().toString());
        return view(s, me);
    }

    @Transactional(readOnly = true)
    public List<ScheduledView> list(AuthenticatedUser me) {
        return repo.listFor(me.userId(), clock.instant().minus(Duration.ofDays(7))).stream().map(s -> view(s, me)).toList();
    }

    @Transactional
    public void cancel(AuthenticatedUser me, UUID id) {
        ScheduledMessage s = mine(me, id);
        if (s.getStatus() == ScheduledMessage.Status.SENT) throw ApiException.invalidState("This message was already sent.");
        if (s.getStatus() == ScheduledMessage.Status.SENDING) throw ApiException.invalidState("This message is being sent right now.");
        s.cancel(clock.instant());
        repo.save(s);
        audit.success(me.userId(), me.deviceId(), "MESSAGE_SCHEDULE_CANCELLED", "scheduled_message", id.toString());
    }

    /** Move a waiting message to another time (the encrypted copy stays as it is). */
    @Transactional
    public ScheduledView reschedule(AuthenticatedUser me, UUID id, Reschedule req) {
        ScheduledMessage s = mine(me, id);
        if (s.getStatus() != ScheduledMessage.Status.SCHEDULED) throw ApiException.invalidState("Only a waiting message can be moved.");
        checkWhen(req.sendAt());
        s.reschedule(req.sendAt(), clock.instant());
        return view(repo.save(s), me);
    }

    /**
     * The phone sent a NEEDS_PHONE / FAILED message itself (re-encrypted): record it as done so it isn't listed or
     * retried again. {@code envelopeId} is what the normal send returned.
     */
    @Transactional
    public ScheduledView markSentByPhone(AuthenticatedUser me, UUID id, UUID envelopeId) {
        ScheduledMessage s = mine(me, id);
        if (s.getStatus() == ScheduledMessage.Status.SENT) return view(s, me);
        if (s.getStatus() != ScheduledMessage.Status.NEEDS_PHONE && s.getStatus() != ScheduledMessage.Status.FAILED) {
            throw ApiException.invalidState("This message is still scheduled.");
        }
        s.sent(envelopeId, clock.instant());
        return view(repo.save(s), me);
    }

    // ---------------------------------------------------------------- the runner

    /** Every 15 s: send what is due. Several instances can run this; SKIP LOCKED gives each row to one of them. */
    @Scheduled(fixedDelayString = "${exiwave.scheduled-messages.poll:PT15S}", initialDelayString = "PT40S")
    public void sendDue() {
        try {
            Instant now = clock.instant();
            tx.executeWithoutResult(st -> repo.requeueStale(now.minus(Duration.ofMinutes(5)), now));
            List<UUID> due = tx.execute(st -> {
                List<UUID> ids = repo.claimDue(clock.instant(), 50);
                for (UUID id : ids) repo.findById(id).ifPresent(s -> { s.claim(clock.instant()); repo.save(s); });
                return ids;
            });
            if (due != null) for (UUID id : due) sendOne(id);
        } catch (RuntimeException e) {
            log.warn("scheduled message loop failed: {}", e.toString());
        }
    }

    /** One message, in its own transaction; never throws. */
    void sendOne(UUID id) {
        try {
            tx.executeWithoutResult(st -> repo.findById(id).ifPresent(this::deliver));
        } catch (RuntimeException e) {
            // The send's own transaction rolled back: record the outcome in a fresh one.
            String reason = e instanceof ApiException ? e.getMessage() : "Couldn't be sent.";
            tx.executeWithoutResult(st -> repo.findById(id).ifPresent(s -> {
                if (s.getStatus() == ScheduledMessage.Status.SENDING) { s.fail(ScheduledMessage.Status.FAILED, reason, clock.instant()); repo.save(s); }
            }));
            if (!(e instanceof ApiException)) log.warn("scheduled message {} failed: {}", id, e.toString());
        }
    }

    private void deliver(ScheduledMessage s) {
        if (s.getStatus() != ScheduledMessage.Status.SENDING) return;
        Instant now = clock.instant();
        if (!users.existsActive(s.getSenderId())) { s.fail(ScheduledMessage.Status.CANCELLED, "Account not active.", now); repo.save(s); return; }
        Device sender = devices.findById(s.getSenderDeviceId()).orElse(null);
        if (sender == null || sender.getRevokedAt() != null) {
            // The phone that scheduled it was signed out: another of the sender's devices can't decrypt the note of
            // what was scheduled, so leave it for the sender to resend.
            s.fail(ScheduledMessage.Status.NEEDS_PHONE, "The phone that scheduled this was signed out.", now); repo.save(s); return;
        }
        AuthenticatedUser as = new AuthenticatedUser(s.getSenderId(), s.getSenderDeviceId(), null);
        try {
            SendResult r;
            if ("DIRECT".equals(s.getKind())) {
                SendDirectRequest req = json.readValue(s.getRequestJson(), SendDirectRequest.class);
                List<String> missing = missingDevices(List.of(req.recipientUserId()), req.deviceCiphertexts(), snapshot(s));
                if (!missing.isEmpty()) { needsPhone(s, now); return; }
                r = messaging.sendDirect(as, req);
            } else {
                SendGroupRequest req = json.readValue(s.getRequestJson(), SendGroupRequest.class);
                if (!groups.canPost(req.groupId(), s.getSenderId())) { s.fail(ScheduledMessage.Status.FAILED, "You can't post to this group any more.", now); repo.save(s); return; }
                List<UUID> members = groups.memberIds(req.groupId()).stream().filter(m -> !m.equals(s.getSenderId())).toList();
                Set<UUID> blocked = relationships.blockedEitherDirectionAmong(s.getSenderId(), members);
                List<String> missing = missingDevices(members.stream().filter(m -> !blocked.contains(m)).toList(), req.deviceCiphertexts(), snapshot(s));
                if (!missing.isEmpty()) { needsPhone(s, now); return; }
                r = messaging.sendGroup(as, req);
            }
            s.sent(r.envelopeId(), clock.instant());
            repo.save(s);
        } catch (JsonProcessingException e) {
            s.fail(ScheduledMessage.Status.FAILED, "Couldn't be sent.", now); repo.save(s);
        }
    }

    private void needsPhone(ScheduledMessage s, Instant now) {
        s.fail(ScheduledMessage.Status.NEEDS_PHONE, "A recipient has a new device — open ExiWave to send it.", now);
        repo.save(s);
    }

    /**
     * Devices of these users that can't read the stored copy: an active device with published keys that has no
     * encrypted copy, or whose keys changed since it was scheduled. (Devices without keys can't receive encrypted
     * messages at all — a normal send skips them too.)
     */
    List<String> missingDevices(List<UUID> users, Map<UUID, String> perDevice, Map<String, Integer> snapshot) {
        Set<UUID> have = perDevice == null ? Set.of() : perDevice.keySet();
        List<String> out = new ArrayList<>();
        for (UUID u : users) for (Device d : devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(u)) {
            if (d.getIdentityKey() == null) continue;
            Integer then = snapshot.get(d.getId().toString());
            if (!have.contains(d.getId()) || (then != null && then != d.getKeyVersion())) out.add(d.getId().toString());
        }
        return out;
    }

    /** {deviceId: keyVersion} of these users' devices that can receive encrypted messages. */
    Map<String, Integer> keyVersions(List<UUID> users) {
        Map<String, Integer> out = new TreeMap<>();
        for (UUID u : users) for (Device d : devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(u)) if (d.getIdentityKey() != null) out.put(d.getId().toString(), d.getKeyVersion());
        return out;
    }

    private Map<String, Integer> snapshot(ScheduledMessage s) {
        try { return json.readValue(s.getKeySnapshot(), new com.fasterxml.jackson.core.type.TypeReference<Map<String, Integer>>() {}); }
        catch (JsonProcessingException e) { return Map.of(); }
    }

    // ---------------------------------------------------------------- helpers

    static void checkWhen(Instant sendAt, Instant now) {
        if (sendAt.isBefore(now.plus(MIN_AHEAD))) throw ApiException.badRequest("Pick a time at least a minute from now.");
        if (sendAt.isAfter(now.plus(MAX_AHEAD))) throw ApiException.badRequest("Messages can be scheduled up to 30 days ahead.");
    }
    private void checkWhen(Instant sendAt) { checkWhen(sendAt, clock.instant()); }

    private ScheduledMessage mine(AuthenticatedUser me, UUID id) {
        ScheduledMessage s = repo.findById(id).orElseThrow(() -> ApiException.notFound("Scheduled message"));
        if (!s.getSenderId().equals(me.userId())) throw ApiException.notFound("Scheduled message");
        return s;
    }

    private static ScheduledView view(ScheduledMessage s, AuthenticatedUser me) {
        return new ScheduledView(s.getId(), s.getKind(), s.getTargetId(), s.getClientMessageId(), s.getSendAt(), s.getStatus().name(),
                s.getFailureReason(), s.getEnvelopeId(), s.getSentAt(), s.getCreatedAt(), s.getSenderDeviceId().equals(me.deviceId()));
    }

    @Override public String domain() { return "scheduled-messages"; }

    @Override
    @Transactional
    public void eraseUserData(UUID userId) { repo.deleteBySenderId(userId); }
}
