package com.exiwave.messaging;

import com.exiwave.common.audit.AuditService;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.groups.GroupMembershipQuery;
import com.exiwave.messaging.dto.MessagingDtos.DisappearingRequest;
import com.exiwave.messaging.dto.MessagingDtos.DisappearingView;
import com.exiwave.privacy.Channel;
import com.exiwave.privacy.CommunicationAuthorizationService;
import com.exiwave.contacts.RelationshipQuery;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/**
 * TC-258: disappearing messages decided by the server.
 * <ul>
 *   <li>A conversation has one timer (off, 24 h, 7 d, 30 d). Either person in a direct chat, or any member of a
 *       group, may change it; nobody else can (a direct chat also needs the same right as sending a message).</li>
 *   <li>The change is stored first; only then is the event sent, as a server system envelope ("chat-timer"), to
 *       every device of everyone in the chat — so both people see "turned on by … on <date> at <time>", also
 *       devices that are offline now, and nobody sees an event for a change that didn't happen.</li>
 *   <li>Each message accepted afterwards gets disappear_at = server time + timer ({@link MessagingService#applyTimer}).
 *       The server's copy expires then too, and sync never hands out a disappeared message.</li>
 * </ul>
 * Message content stays end-to-end encrypted: the server only ever knows the timer and the times.
 */
@Service
public class DisappearingService {
    public static final Set<Integer> ALLOWED = Set.of(0, 86_400, 7 * 86_400, 30 * 86_400);
    public static final String EVENT_TYPE = "chat-timer";

    /** Lookup used by MessagingService when a message is accepted. */
    @FunctionalInterface
    public interface Timers { int ttlSeconds(String convKey); }

    private final JdbcTemplate jdbc;
    private final GroupMembershipQuery groups;
    private final CommunicationAuthorizationService authz;
    private final RelationshipQuery relationships;
    private final MessagingService messaging;
    private final RateLimiter rateLimiter;
    private final AuditService audit;
    private final Clock clock;

    public DisappearingService(JdbcTemplate jdbc, GroupMembershipQuery groups, CommunicationAuthorizationService authz, RelationshipQuery relationships,
                               @org.springframework.context.annotation.Lazy MessagingService messaging, RateLimiter rateLimiter, AuditService audit, Clock clock) {
        this.jdbc = jdbc;
        this.groups = groups;
        this.authz = authz;
        this.relationships = relationships;
        this.messaging = messaging;
        this.rateLimiter = rateLimiter;
        this.audit = audit;
        this.clock = clock;
    }

    @org.springframework.context.annotation.Bean
    static Timers conversationTimers(JdbcTemplate jdbc) {
        return key -> {
            List<Integer> r = jdbc.query("SELECT ttl_seconds FROM conversation_timer WHERE conv_key = ?", (rs, i) -> rs.getInt(1), key);
            return r.isEmpty() ? 0 : Math.max(0, r.get(0));
        };
    }

    /** Same key for both people: the two user ids in a fixed order. */
    public static String directKey(UUID a, UUID b) {
        return a.compareTo(b) <= 0 ? "d:" + a + ":" + b : "d:" + b + ":" + a;
    }
    public static String groupKey(UUID groupId) { return "g:" + groupId; }

    @Transactional(readOnly = true)
    public DisappearingView get(AuthenticatedUser me, UUID peerId, UUID groupId) {
        String key = authorizedKey(me, peerId, groupId, false);
        return view(key, peerId, groupId);
    }

    @Transactional
    public DisappearingView set(AuthenticatedUser me, DisappearingRequest req) {
        rateLimiter.check("dm:timer:" + me.userId(), 60, Duration.ofHours(1));
        int ttl = req.ttlSeconds() == null ? -1 : req.ttlSeconds();
        if (!ALLOWED.contains(ttl)) throw ApiException.badRequest("Choose 24 hours, 7 days, 30 days or off.");
        String key = authorizedKey(me, req.peerId(), req.groupId(), true);
        DisappearingView before = view(key, req.peerId(), req.groupId());
        if (before.ttlSeconds() == ttl) return before; // nothing changes, no event
        Instant now = clock.instant();
        jdbc.update("""
                INSERT INTO conversation_timer (conv_key, ttl_seconds, changed_by, changed_at) VALUES (?, ?, ?, ?)
                ON CONFLICT (conv_key) DO UPDATE SET ttl_seconds = EXCLUDED.ttl_seconds, changed_by = EXCLUDED.changed_by, changed_at = EXCLUDED.changed_at""",
                key, ttl, me.userId(), Timestamp.from(now));
        // The event to everyone in the chat (every device, delivered also when they come online later).
        Map<String, Object> event = new LinkedHashMap<>();
        event.put("eventId", UUID.randomUUID().toString());
        event.put("conversationType", req.groupId() != null ? "GROUP" : "DIRECT");
        if (req.groupId() != null) event.put("groupId", req.groupId().toString());
        event.put("by", me.userId().toString());
        event.put("ttlSeconds", ttl);
        event.put("previous", before.ttlSeconds());
        event.put("at", now.toString());
        List<UUID> people = req.groupId() != null ? groups.memberIds(req.groupId()) : List.of(me.userId(), req.peerId());
        for (UUID u : people) {
            Map<String, Object> forUser = new LinkedHashMap<>(event);
            // In a direct chat each side needs the OTHER person's id to know which chat it is.
            if (req.groupId() == null) forUser.put("peerId", (u.equals(me.userId()) ? req.peerId() : me.userId()).toString());
            messaging.sendSystem(u, EVENT_TYPE, forUser, "message.new");
        }
        audit.record(me.userId(), me.deviceId(), "DISAPPEARING_TIMER_SET", req.groupId() != null ? "group" : "direct",
                req.groupId() != null ? req.groupId().toString() : req.peerId().toString(), "SUCCESS", String.valueOf(ttl));
        return new DisappearingView(req.groupId() != null ? "GROUP" : "DIRECT", req.peerId(), req.groupId(), ttl, me.userId(), now);
    }

    private String authorizedKey(AuthenticatedUser me, UUID peerId, UUID groupId, boolean changing) {
        if ((peerId == null) == (groupId == null)) throw ApiException.badRequest("Give either peerId or groupId.");
        if (groupId != null) {
            if (!groups.isMember(groupId, me.userId())) throw ApiException.notFound("Group");
            return groupKey(groupId);
        }
        if (peerId.equals(me.userId())) throw ApiException.badRequest("Disappearing messages are for chats with someone else.");
        if (relationships.isBlockedEitherDirection(me.userId(), peerId)) throw ApiException.notFound("Chat");
        if (changing && !authz.authorize(me.userId(), peerId, Channel.MESSAGE).authorized()) throw ApiException.forbidden("You can't change this chat.");
        return directKey(me.userId(), peerId);
    }

    private DisappearingView view(String key, UUID peerId, UUID groupId) {
        List<DisappearingView> r = jdbc.query("SELECT ttl_seconds, changed_by, changed_at FROM conversation_timer WHERE conv_key = ?",
                (rs, i) -> new DisappearingView(groupId != null ? "GROUP" : "DIRECT", peerId, groupId, rs.getInt(1),
                        rs.getObject(2, UUID.class), rs.getTimestamp(3).toInstant()), key);
        return r.isEmpty() ? new DisappearingView(groupId != null ? "GROUP" : "DIRECT", peerId, groupId, 0, null, null) : r.get(0);
    }
}
