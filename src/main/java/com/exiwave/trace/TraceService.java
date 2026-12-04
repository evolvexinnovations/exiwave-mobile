package com.exiwave.trace;

import com.exiwave.common.audit.AuditService;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.lifecycle.AccountDataEraser;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.connect.access.ConnectAccess;
import com.exiwave.identity.User;
import com.exiwave.identity.UserRepository;
import jakarta.validation.constraints.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Security records (3 Dec 2026):
 * <ul>
 *   <li>sign-in history — IP, city (from CloudFront), device and, if the person allowed it, GPS at sign-in;</li>
 *   <li>a private address the person enters;</li>
 *   <li>the first originator of forwarded messages (content stays end-to-end encrypted).</li>
 * </ul>
 * The person sees their own sign-ins and address. Only super admins can see anyone else's, with a written reason,
 * and every look is written to the audit log.
 */
@Service
public class TraceService implements AccountDataEraser {
    static final int MANY_TIMES = 5;   // "Forwarded many times" from this many hops (WhatsApp uses 5)

    private final TraceStore store;
    private final ConnectAccess access;
    private final AuditService audit;
    private final UserRepository users;
    private final RateLimiter rateLimiter;
    private final JdbcTemplate jdbc;
    private final Clock clock;

    public TraceService(TraceStore store, ConnectAccess access, AuditService audit, UserRepository users, RateLimiter rateLimiter, JdbcTemplate jdbc, Clock clock) {
        this.store = store;
        this.access = access;
        this.audit = audit;
        this.users = users;
        this.rateLimiter = rateLimiter;
        this.jdbc = jdbc;
        this.clock = clock;
    }

    // ---------------------------------------------------------------- the person's own data

    public record LoginLocation(@NotNull @DecimalMin("-90") @DecimalMax("90") Double latitude,
                                @NotNull @DecimalMin("-180") @DecimalMax("180") Double longitude,
                                @PositiveOrZero @Max(100000) Double accuracyM) {}

    public List<TraceStore.LoginEvent> myLogins(AuthenticatedUser me) { return store.logins(me.userId(), 50); }

    public boolean setLoginLocation(AuthenticatedUser me, LoginLocation req) {
        rateLimiter.check("trace:loc:" + me.userId(), 20, Duration.ofHours(1));
        return store.setLocation(me.userId(), me.deviceId(), req.latitude(), req.longitude(), req.accuracyM(), clock.instant());
    }

    public record DetailsRequest(@Size(max = 200) String addressLine, @Size(max = 80) String city, @Size(max = 80) String state,
                                 @Size(max = 16) String postalCode, @Size(max = 64) String country) {}

    public TraceStore.PrivateDetails myDetails(AuthenticatedUser me) {
        return store.details(me.userId()).orElse(new TraceStore.PrivateDetails(null, null, null, null, null, null));
    }

    public TraceStore.PrivateDetails saveMyDetails(AuthenticatedUser me, DetailsRequest req) {
        Instant now = clock.instant();
        var d = new TraceStore.PrivateDetails(clean(req.addressLine()), clean(req.city()), clean(req.state()), clean(req.postalCode()), clean(req.country()), now);
        store.saveDetails(me.userId(), d, now);
        audit.record(me.userId(), me.deviceId(), "PRIVATE_DETAILS_UPDATED", "user", me.userId().toString(), "SUCCESS", null);
        return d;
    }

    // ---------------------------------------------------------------- forwards

    /**
     * Before sending a forwarded message. First forward of a message: {@code originUserId} (whom it came from, or
     * yourself) + {@code sourceMessageId}. Later forwards: the {@code originId} the message carries.
     */
    public record ForwardRequest(@NotBlank @Size(max = 64) @Pattern(regexp = "[A-Za-z0-9._:-]+") String clientMessageId,
                                 UUID toUserId, UUID toGroupId, UUID originId, UUID originUserId,
                                 @Size(max = 64) @Pattern(regexp = "[A-Za-z0-9._:-]*") String sourceMessageId,
                                 @NotNull @Min(1) @Max(100000) Integer hops,
                                 @Size(max = 64) @Pattern(regexp = "[A-Za-z0-9_-]*") String fingerprint,
                                 @Size(max = 7) @Pattern(regexp = "(\\d{4}-\\d{2})?") String epoch,
                                 Boolean urlFlagged) {
        /** Older apps send no fingerprint. */
        public ForwardRequest(String clientMessageId, UUID toUserId, UUID toGroupId, UUID originId, UUID originUserId, String sourceMessageId, Integer hops) {
            this(clientMessageId, toUserId, toGroupId, originId, originUserId, sourceMessageId, hops, null, null, null);
        }
    }
    /** {@code risk}/{@code reasons}/{@code advice}: how this message has circulated (EXI-SIP), for the sender's own warning. */
    public record ForwardResult(UUID originId, int hops, boolean manyTimes, String risk, List<com.exiwave.sip.Sip.Reason> reasons, String advice) {
        public ForwardResult(UUID originId, int hops, boolean manyTimes) { this(originId, hops, manyTimes, "LOW", List.of(), ""); }
    }

    private com.exiwave.sip.ForwardIntelService forwardIntel;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void setForwardIntel(com.exiwave.sip.ForwardIntelService forwardIntel) { this.forwardIntel = forwardIntel; }

    @Transactional
    public ForwardResult recordForward(AuthenticatedUser me, ForwardRequest req) {
        rateLimiter.check("trace:fwd:" + me.userId(), 600, Duration.ofMinutes(1));
        if ((req.toUserId() == null) == (req.toGroupId() == null)) throw ApiException.badRequest("Specify a recipient or a group.");
        Instant now = clock.instant();
        UUID originId;
        if (req.originId() != null) {
            originId = store.origin(req.originId()).map(TraceStore.ForwardOrigin::id).orElseThrow(() -> ApiException.notFound("Forward origin"));
        } else {
            if (req.originUserId() == null || req.sourceMessageId() == null || req.sourceMessageId().isBlank())
                throw ApiException.badRequest("A first forward needs who the message came from and its id.");
            if (!users.existsById(req.originUserId())) throw ApiException.notFound("User");
            originId = store.originFor(req.originUserId(), req.sourceMessageId(), now);
        }
        UUID eventId = store.recordForward(originId, me.userId(), req.clientMessageId(), req.toUserId(), req.toGroupId(), req.hops(), now);
        if (forwardIntel == null) return new ForwardResult(originId, req.hops(), req.hops() >= MANY_TIMES);
        // Limits, fingerprint counting and risk. A refusal (limit reached, account under review) undoes the forward above.
        var check = forwardIntel.onForward(me.userId(), com.exiwave.sip.Sip.Product.EXIWAVE, blankToNull(req.epoch()), blankToNull(req.fingerprint()),
                Boolean.TRUE.equals(req.urlFlagged()), eventId, originId);
        return new ForwardResult(originId, req.hops(), req.hops() >= MANY_TIMES, check.risk(), check.reasons(), check.recommendation());
    }

    // ---------------------------------------------------------------- super admin (audited)

    public record DeviceRow(UUID id, String platform, String model, String manufacturer, String osVersion, String hardwareId,
                            String appVersion, Instant createdAt, Instant lastSeenAt, Instant revokedAt) {}
    public record PersonData(UUID userId, String phoneNumber, String displayName, String state, Instant joinedAt,
                             TraceStore.PrivateDetails address, List<DeviceRow> devices, List<TraceStore.LoginEvent> logins,
                             Map<String, Object> forwards) {}
    public record Person(UUID userId, String phoneNumber, String displayName) {}
    public record OriginTrace(UUID originId, Person originator, String sourceMessageId, Instant firstForwardedAt,
                              int forwardCount, int maxHops, List<TraceStore.ForwardEvent> forwards) {}

    @Transactional
    public PersonData personData(AuthenticatedUser me, UUID userId, String reason) {
        access.requireSuperAdmin(me);
        String why = reason(reason);
        User u = users.findById(userId).orElseThrow(() -> ApiException.notFound("User"));
        audit.record(me.userId(), me.deviceId(), "ADMIN_VIEWED_PERSONAL_DATA", "user", userId.toString(), "SUCCESS", why);
        List<DeviceRow> devices = jdbc.query("""
                select id, platform, model, manufacturer, os_version, hardware_id, app_version, created_at, last_seen_at, revoked_at
                  from device where user_id = ? order by created_at desc limit 50""",
                (rs, i) -> new DeviceRow(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5), rs.getString(6),
                        rs.getString(7), ts(rs.getTimestamp(8)), ts(rs.getTimestamp(9)), ts(rs.getTimestamp(10))), userId);
        return new PersonData(u.getId(), u.getPhoneE164(), u.getDisplayName(), String.valueOf(u.getState()), u.getCreatedAt(),
                store.details(userId).orElse(null), devices, store.logins(userId, 100), store.forwardCounts(userId));
    }

    @Transactional
    public OriginTrace forwardTrace(AuthenticatedUser me, UUID originId, String reason) {
        access.requireSuperAdmin(me);
        String why = reason(reason);
        TraceStore.ForwardOrigin o = store.origin(originId).orElseThrow(() -> ApiException.notFound("Forward origin"));
        audit.record(me.userId(), me.deviceId(), "ADMIN_VIEWED_FORWARD_TRACE", "forward_origin", originId.toString(), "SUCCESS", why);
        User u = users.findById(o.originUserId()).orElse(null);
        List<TraceStore.ForwardEvent> events = store.forwards(originId, 500);
        int maxHops = events.stream().mapToInt(TraceStore.ForwardEvent::hops).max().orElse(0);
        return new OriginTrace(o.id(), new Person(o.originUserId(), u == null ? null : u.getPhoneE164(), u == null ? null : u.getDisplayName()),
                o.sourceMessageId(), o.createdAt(), events.size(), maxHops, events);
    }

    /** A reason is required for every look (it goes into the audit log). Package-private for tests. */
    static String reason(String reason) {
        String r = reason == null ? "" : reason.replaceAll("\\p{Cntrl}", " ").trim();
        if (r.length() < 10) throw ApiException.badRequest("Give a reason (at least 10 characters) — it is recorded in the audit log.");
        return r.length() > 300 ? r.substring(0, 300) : r;
    }

    private static String blankToNull(String s) { return s == null || s.isBlank() ? null : s; }

    private static String clean(String s) { return LoginEventRecorder.cut(s, 200); }
    private static Instant ts(java.sql.Timestamp t) { return t == null ? null : t.toInstant(); }

    // ---------------------------------------------------------------- account deletion

    @Override public String domain() { return "trace"; }
    @Override public void eraseUserData(UUID userId) { store.erase(userId); }
}
