package com.exiwave.verification;

import com.exiwave.common.audit.AuditService;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.connect.access.ConnectAccess;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.*;

/**
 * 11 Dec: the blue verified badge. The ONLY writer of account_verification / account_verification_event
 * (V96). Every grant and revoke is checked server-side with ConnectAccess.requireSuperAdmin - never by what
 * the console chooses to show - and recorded both in the event history and the audit log.
 *
 * Apps read the badge from {@link #verifiedIds()}: the (small) set of currently verified account ids,
 * cached here for a few seconds and invalidated on every change, so a revoke disappears everywhere on the
 * apps' next refresh with no app update needed. Users have no endpoint that writes here.
 */
@Service
public class AccountVerificationService {
    public static final Set<String> TYPES = Set.of("INDIVIDUAL", "BUSINESS", "OFFICIAL");
    static final Duration CACHE_TTL = Duration.ofSeconds(20);

    private final JdbcTemplate jdbc;
    private final ConnectAccess access;
    private final AuditService audit;
    private final Clock clock;

    private volatile Snapshot cache;

    public record Snapshot(List<UUID> ids, Instant version, Instant loadedAt) {}

    public AccountVerificationService(JdbcTemplate jdbc, ConnectAccess access, AuditService audit, Clock clock) {
        this.jdbc = jdbc; this.access = access; this.audit = audit; this.clock = clock;
    }

    // ── read (any signed-in user) ────────────────────────────────────────────────────────────────────────
    /** Currently verified, non-deleted accounts. Ids only: the badge is public, nothing else is exposed. */
    public Snapshot verifiedIds() {
        Snapshot s = cache;
        Instant now = clock.instant();
        if (s != null && s.loadedAt().plus(CACHE_TTL).isAfter(now)) return s;
        // 29 Dec (owner: "no blue tick for business account"): a business ExiWave verified (business_account.verified)
        // gets the same blue badge everywhere — chat list, chat header, contact info — on the phone and the web.
        List<UUID> ids = jdbc.queryForList("""
                select v.user_id from account_verification v join app_user u on u.id = v.user_id
                 where v.verification_status = 'VERIFIED' and u.state <> 'DELETED'
                union
                select b.user_id from business_account b join app_user u on u.id = b.user_id
                 where b.verified and b.status <> 'SUSPENDED' and u.state <> 'DELETED'
                order by 1""", UUID.class);
        Timestamp max = jdbc.queryForObject("""
                select greatest((select max(updated_at) from account_verification),
                                (select max(coalesce(verified_at, updated_at)) from business_account))""", Timestamp.class);
        s = new Snapshot(List.copyOf(ids), max == null ? Instant.EPOCH : max.toInstant(), now);
        cache = s;
        return s;
    }

    public boolean isVerified(UUID userId) { return userId != null && verifiedIds().ids().contains(userId); }

    void invalidate() { cache = null; }

    // ── admin (SUPER_ADMIN only, enforced here) ──────────────────────────────────────────────────────────
    public record Page(List<Map<String, Object>> items, int page, boolean hasMore) {}

    @Transactional(readOnly = true)
    public Page search(AuthenticatedUser me, String q, String filter, String accountType, int page) {
        access.requireSuperAdmin(me);
        int pg = Math.max(0, Math.min(page, 10_000));
        String f = filter == null ? "" : filter.trim().toUpperCase(Locale.ROOT);
        String where = switch (f) {
            case "VERIFIED" -> "v.verification_status = 'VERIFIED'";
            case "UNVERIFIED" -> "(v.user_id is null or v.verification_status <> 'VERIFIED')";
            case "REVOKED" -> "v.verification_status = 'REVOKED'";
            default -> "true";
        };
        String type = accountType == null ? "" : accountType.trim().toUpperCase(Locale.ROOT);
        if (!type.isEmpty() && !Set.of("PERSON", "BUSINESS").contains(type)) throw ApiException.badRequest("Unknown account type.");
        String like = q == null || q.isBlank() ? null
                : "%" + q.trim().toLowerCase(Locale.ROOT).replace("\\", "").replace("%", "").replace("_", "\\_") + "%";
        List<Map<String, Object>> rows = jdbc.queryForList("""
                select u.id as "userId", u.display_name as "displayName", u.username, u.account_type as "accountType",
                       u.created_at as "createdAt", u.state,
                       coalesce(v.verification_status, 'UNVERIFIED') as status, v.verification_type as "verificationType",
                       v.verification_reason as reason, v.verified_at as "verifiedAt", vb.display_name as "verifiedBy",
                       v.revoked_at as "revokedAt", rb.display_name as "revokedBy", v.revoke_reason as "revokeReason",
                       ba.display_name as "businessName"
                  from app_user u
                  left join account_verification v on v.user_id = u.id
                  left join app_user vb on vb.id = v.verified_by
                  left join app_user rb on rb.id = v.revoked_by
                  left join business_account ba on ba.user_id = u.id
                 where u.state <> 'DELETED' and""" + " " + where + """
                   and (cast(? as varchar) = '' or u.account_type = cast(? as varchar))
                   and (cast(? as varchar) is null or lower(u.display_name) like cast(? as varchar)
                        or lower(coalesce(u.username, '')) like cast(? as varchar) or lower(coalesce(ba.display_name, '')) like cast(? as varchar)
                        or cast(u.id as varchar) = lower(trim(cast(? as varchar))))
                 order by (v.verification_status = 'VERIFIED') desc nulls last, v.updated_at desc nulls last, u.created_at desc
                 limit 51 offset ?""",
                type, type, like, like, like, like, q == null ? "" : q, pg * 50);
        boolean more = rows.size() > 50;
        return new Page(more ? rows.subList(0, 50) : rows, pg, more);
    }

    @Transactional(readOnly = true)
    public List<Map<String, Object>> history(AuthenticatedUser me, UUID userId) {
        access.requireSuperAdmin(me);
        return jdbc.queryForList("""
                select e.id, e.action, e.verification_type as "verificationType", e.reason, e.created_at as "at",
                       coalesce(a.display_name, case when e.actor_id is null then 'System' end) as actor
                  from account_verification_event e left join app_user a on a.id = e.actor_id
                 where e.user_id = ? order by e.created_at desc limit 200""", userId);
    }

    @Transactional
    public Map<String, Object> verify(AuthenticatedUser me, UUID userId, String verificationType, String reasonText) {
        access.requireSuperAdmin(me);
        String why = reason(reasonText);
        Map<String, Object> user = user(userId);
        String type = verificationType == null || verificationType.isBlank()
                ? ("BUSINESS".equals(user.get("account_type")) ? "BUSINESS" : "INDIVIDUAL")
                : verificationType.trim().toUpperCase(Locale.ROOT);
        if (!TYPES.contains(type)) throw ApiException.badRequest("Unknown verification type.");
        if ("BUSINESS".equals(type) && !"BUSINESS".equals(user.get("account_type")))
            throw ApiException.badRequest("Only a business account can get a business verification.");
        Timestamp now = Timestamp.from(clock.instant());
        // One row per account (primary key): re-verifying a revoked account updates it, never duplicates it.
        int changed = jdbc.update("""
                insert into account_verification (user_id, verification_status, verification_type, verification_reason, verified_at, verified_by, updated_at)
                values (?, 'VERIFIED', ?, ?, ?, ?, ?)
                on conflict (user_id) do update set verification_status = 'VERIFIED', verification_type = excluded.verification_type,
                    verification_reason = excluded.verification_reason, verified_at = excluded.verified_at, verified_by = excluded.verified_by,
                    revoked_at = null, revoked_by = null, revoke_reason = null, updated_at = excluded.updated_at
                 where account_verification.verification_status <> 'VERIFIED' or account_verification.verification_type <> excluded.verification_type""",
                userId, type, why, now, me.userId(), now);
        if (changed == 0) throw ApiException.conflict("This account is already verified.");
        event(userId, "VERIFIED", type, why, me.userId(), now);
        audit.record(me.userId(), me.deviceId(), "ACCOUNT_VERIFIED", "user", userId.toString(), "SUCCESS", type + " | " + why);
        invalidate();
        return Map.of("userId", userId, "status", "VERIFIED", "verificationType", type);
    }

    @Transactional
    public Map<String, Object> revoke(AuthenticatedUser me, UUID userId, String reasonText) {
        access.requireSuperAdmin(me);
        String why = reason(reasonText);
        user(userId);
        Timestamp now = Timestamp.from(clock.instant());
        int changed = jdbc.update("""
                update account_verification set verification_status = 'REVOKED', revoked_at = ?, revoked_by = ?, revoke_reason = ?, updated_at = ?
                 where user_id = ? and verification_status = 'VERIFIED'""", now, me.userId(), why, now, userId);
        if (changed == 0) throw ApiException.conflict("This account isn't verified.");
        event(userId, "REVOKED", null, why, me.userId(), now);
        audit.record(me.userId(), me.deviceId(), "ACCOUNT_VERIFICATION_REVOKED", "user", userId.toString(), "SUCCESS", why);
        invalidate();
        return Map.of("userId", userId, "status", "REVOKED");
    }

    private void event(UUID userId, String action, String type, String why, UUID actor, Timestamp at) {
        jdbc.update("insert into account_verification_event (id, user_id, action, verification_type, reason, actor_id, created_at) values (?, ?, ?, ?, ?, ?, ?)",
                UUID.randomUUID(), userId, action, type, why, actor, at);
    }

    private Map<String, Object> user(UUID userId) {
        List<Map<String, Object>> rows = jdbc.queryForList("select id, account_type, state from app_user where id = ?", userId);
        if (rows.isEmpty() || "DELETED".equals(rows.get(0).get("state"))) throw ApiException.notFound("Account");
        return rows.get(0);
    }

    static String reason(String r) {
        String why = r == null ? "" : r.trim();
        if (why.length() < 10) throw ApiException.badRequest("Give a reason of at least 10 characters (it's recorded in the audit log).");
        if (why.length() > 500) throw ApiException.badRequest("Keep the reason under 500 characters.");
        return why;
    }
}
