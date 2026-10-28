package com.exiwave.realtime;

import com.exiwave.common.events.DomainEvents;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.contacts.RelationshipQuery;
import com.exiwave.groups.GroupMembershipQuery;
import com.exiwave.identity.Device;
import com.exiwave.identity.DeviceRepository;
import com.exiwave.presence.PresencePrivacyService;
import com.exiwave.privacy.Channel;
import com.exiwave.privacy.CommunicationAuthorizationService;
import jakarta.validation.constraints.NotNull;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.util.*;

/**
 * Ephemeral "is typing / is recording" relay. Nothing is stored or queued: frames go only to devices
 * that are connected right now and carry a short TTL, so indicators expire on their own (lost
 * connection, app killed) and nothing stale is ever replayed when a setting is turned back on.
 *
 * Not relayed when: the sender turned typing indicators off personally; the group disabled typing
 * (or recording) indicators; the sender may not post / message the target; a block exists. Recipients
 * who turned their own typing indicators off don't receive others' either (reciprocal, like receipts).
 */
@Service
public class TypingService {
    public enum Kind { TYPING, RECORDING, STOP }
    public enum Conversation { DIRECT, GROUP }
    public record TypingRequest(@NotNull Conversation conversationType, UUID peerId, UUID groupId, @NotNull Kind kind) {}

    public static final long TTL_MS = 6_000;

    private final GroupMembershipQuery groups;
    private final CommunicationAuthorizationService authz;
    private final RelationshipQuery relationships;
    private final PresencePrivacyService presencePrivacy;
    private final DeviceRepository devices;
    private final RateLimiter rateLimiter;
    private final ApplicationEventPublisher events;

    public TypingService(GroupMembershipQuery groups, CommunicationAuthorizationService authz, RelationshipQuery relationships,
                         PresencePrivacyService presencePrivacy, DeviceRepository devices, RateLimiter rateLimiter, ApplicationEventPublisher events) {
        this.groups = groups;
        this.authz = authz;
        this.relationships = relationships;
        this.presencePrivacy = presencePrivacy;
        this.devices = devices;
        this.rateLimiter = rateLimiter;
        this.events = events;
    }

    /** @return number of devices the indicator was relayed to (0 = suppressed). Never throws for policy reasons. */
    public int relay(AuthenticatedUser me, TypingRequest req) {
        try {
            rateLimiter.check("typing:" + me.userId(), 40, Duration.ofSeconds(20));
        } catch (RuntimeException limited) {
            return 0;
        }
        if (!presencePrivacy.typingEnabled(me.userId())) return 0;
        List<UUID> recipients;
        if (req.conversationType() == Conversation.GROUP) {
            if (req.groupId() == null || !groups.canPost(req.groupId(), me.userId())) return 0;
            GroupMembershipQuery.GroupPrivacy p = groups.privacy(req.groupId());
            if (req.kind() == Kind.TYPING && !p.typing()) return 0;
            if (req.kind() == Kind.RECORDING && !p.recording()) return 0;
            if (req.kind() == Kind.STOP && !p.typing() && !p.recording()) return 0;
            List<UUID> members = groups.memberIds(req.groupId()).stream().filter(id -> !id.equals(me.userId())).toList();
            Set<UUID> blocked = relationships.blockedEitherDirectionAmong(me.userId(), members);
            recipients = members.stream().filter(m -> !blocked.contains(m)).toList();
        } else {
            if (req.peerId() == null || req.peerId().equals(me.userId())) return 0;
            if (relationships.isBlockedEitherDirection(me.userId(), req.peerId())) return 0;
            if (!authz.authorize(me.userId(), req.peerId(), Channel.MESSAGE).authorized()) return 0;
            recipients = List.of(req.peerId());
        }
        recipients = recipients.stream().filter(presencePrivacy::typingEnabled).toList();
        if (recipients.isEmpty()) return 0;
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("conversationType", req.conversationType().name());
        payload.put("groupId", req.groupId() == null ? null : req.groupId().toString());
        payload.put("userId", me.userId().toString());
        payload.put("kind", req.kind().name());
        payload.put("ttlMs", TTL_MS);
        int n = 0;
        for (Device d : devices.findActiveByUserIds(recipients)) {
            events.publishEvent(new DomainEvents.RealtimeFrame(d.getUserId(), d.getId(), "typing", payload));
            n++;
        }
        return n;
    }
}
