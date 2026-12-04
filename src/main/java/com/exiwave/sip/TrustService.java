package com.exiwave.sip;

import com.exiwave.common.audit.AuditService;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.connect.access.ConnectAccess;
import com.exiwave.sip.Sip.Classification;
import com.exiwave.sip.Sip.Reason;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

/**
 * EXI Trust ID and identity trust (Phase 3). One Trust ID per person, made on first need and by a backfill job.
 * Verification records are derived from what the account really did (phone OTP sign-in, passkey), never typed in.
 * Classification follows {@link TrustRules}; a reviewer's decision ({@code manual}) is never overwritten by the rules.
 */
@Service
public class TrustService {
    private final JdbcTemplate jdbc;
    private final SipPolicies policies;
    private final ConnectAccess access;
    private final AuditService audit;
    private final Clock clock;

    public TrustService(JdbcTemplate jdbc, SipPolicies policies, ConnectAccess access, AuditService audit, Clock clock) {
        this.jdbc = jdbc;
        this.policies = policies;
        this.access = access;
        this.audit = audit;
        this.clock = clock;
    }

    public record Verification(String method, String status, Instant verifiedAt) {}
    public record DeviceTrust(UUID deviceId, String name, String platform, int score, String level, List<Reason> reasons, Instant lastSeenAt) {}
    public record TrustView(String trustId, String country, String classification, List<Reason> reasons, String securityStatus,
                            boolean reviewedByPerson, Instant accountCreatedAt, List<Verification> verifications, List<DeviceTrust> devices,
                            long incidentsOpen, Instant updatedAt) {}

    /** The account owner's own Trust ID page. */
    @Transactional
    public TrustView mine(AuthenticatedUser me) {
        refresh(me.userId());
        return view(me.userId());
    }

    /** Make sure the person has a Trust ID (idempotent, safe under races). */
    @Transactional
    public String ensure(UUID userId) {
        Optional<String> existing = trustId(userId);
        if (existing.isPresent()) return existing.get();
        String region = jdbc.query("select phone_region from app_user where id = ?", rs -> rs.next() ? rs.getString(1) : null, userId);
        Instant now = clock.instant();
        for (int i = 0; i < 5; i++) {
            String id = TrustIds.newId(region);
            try {
                int n = jdbc.update("insert into exi_trust_identity (user_id, trust_id, country, classification, created_at, updated_at) values (?,?,?,?,?,?) on conflict (user_id) do nothing",
                        userId, id, region == null ? null : region.toUpperCase(), Classification.UNVERIFIED.name(), Timestamp.from(now), Timestamp.from(now));
                return n > 0 ? id : trustId(userId).orElseThrow();
            } catch (DuplicateKeyException e) { /* the random part collided with another person's: try again */ }
        }
        throw new IllegalStateException("could not allocate a Trust ID");
    }

    public Optional<String> trustId(UUID userId) {
        return jdbc.query("select trust_id from exi_trust_identity where user_id = ?", rs -> rs.next() ? Optional.of(rs.getString(1)) : Optional.<String>empty(), userId);
    }

    /** Re-derive verifications, device trust and the classification from current facts. */
    @Transactional
    public Classification refresh(UUID userId) {
        ensure(userId);
        Instant now = clock.instant();
        Map<String, Object> u = jdbc.queryForMap("select phone_e164, created_at, state from app_user where id = ?", userId);
        boolean phone = u.get("phone_e164") != null;
        boolean passkey = count("select count(*) from passkey_credential where user_id = ?", userId) > 0;
        if (phone) upsertVerification(userId, "PHONE_OTP", now);
        if (passkey && policies.get(Sip.Product.EXIWAVE, "identity").flag("acceptPasskeyAsVerification")) upsertVerification(userId, "PASSKEY", now);
        Instant since30 = now.minus(Duration.ofDays(30)), since90 = now.minus(Duration.ofDays(90));
        long ageDays = Duration.between(((Timestamp) u.get("created_at")).toInstant(), now).toDays();
        var s = new TrustRules.Signals(phone, passkey, false, ageDays,
                count("select count(distinct reporter_id) from abuse_report where reported_user_id = ? and created_at > ?", userId, Timestamp.from(since30)),
                count("select count(*) from user_block where blocked_id = ? and created_at > ?", userId, Timestamp.from(since30)),
                count("select count(*) from exi_detection_event where user_id = ? and risk_level = 'HIGH' and created_at > ?", userId, Timestamp.from(since30)),
                count("select count(*) from exi_detection_event where user_id = ? and risk_level = 'CRITICAL' and created_at > ?", userId, Timestamp.from(since30)),
                count("select count(*) from exi_security_incident where user_id = ? and severity = 'HIGH' and state in ('OPEN','INVESTIGATING')", userId),
                count("select count(*) from exi_security_incident where user_id = ? and severity = 'CRITICAL' and state in ('OPEN','INVESTIGATING')", userId),
                count("select count(*) from exi_security_incident where user_id = ? and state = 'RESOLVED' and resolution like 'CONFIRMED%' and resolved_at > ?", userId, Timestamp.from(since90)),
                policies.get(Sip.Product.EXIWAVE, "identity").flag("requireEmail"));
        TrustRules.Outcome o = TrustRules.classify(s);
        jdbc.update("update exi_trust_identity set classification = ?, reasons = ?, updated_at = ? where user_id = ? and manual = false",
                o.classification().name(), encode(o.reasons()), Timestamp.from(now), userId);
        refreshDevices(userId, now);
        return o.classification();
    }

    private void refreshDevices(UUID userId, Instant now) {
        int newDays = policies.get(Sip.Product.EXIWAVE, "device_trust").num("newDeviceDays");
        List<Map<String, Object>> devices = jdbc.queryForList("select id, created_at, revoked_at from device where user_id = ? order by created_at", userId);
        for (Map<String, Object> d : devices) {
            UUID id = (UUID) d.get("id");
            Instant created = ((Timestamp) d.get("created_at")).toInstant();
            int signIns = count("select count(*) from login_event where device_id = ?", id);
            String firstCountry = jdbc.query("select country from login_event where device_id = ? order by created_at limit 1", rs -> rs.next() ? rs.getString(1) : null, id);
            boolean newCountry = firstCountry != null && count("select count(*) from login_event where user_id = ? and country = ? and created_at < ?", userId, firstCountry, Timestamp.from(created)) == 0
                    && count("select count(*) from login_event where user_id = ? and created_at < ?", userId, Timestamp.from(created)) > 0;
            boolean othersRevoked = count("select count(*) from device where user_id = ? and id <> ? and revoked_at between ? and ?", userId, id,
                    Timestamp.from(created), Timestamp.from(created.plus(Duration.ofHours(24)))) > 0;
            var out = TrustRules.device(new TrustRules.DeviceSignals(Duration.between(created, now).toDays(), newDays, d.get("revoked_at") != null, signIns, newCountry, othersRevoked));
            jdbc.update("""
                    insert into exi_device_trust (device_id, user_id, score, level, reasons, updated_at) values (?,?,?,?,?,?)
                    on conflict (device_id) do update set score = excluded.score, level = excluded.level, reasons = excluded.reasons, updated_at = excluded.updated_at""",
                    id, userId, out.score(), out.level(), encode(out.reasons()), Timestamp.from(now));
        }
    }

    public TrustView view(UUID userId) {
        Map<String, Object> t = jdbc.queryForMap("select trust_id, country, classification, reasons, security_status, manual, updated_at from exi_trust_identity where user_id = ?", userId);
        Instant created = jdbc.queryForObject("select created_at from app_user where id = ?", Timestamp.class, userId).toInstant();
        List<Verification> vs = jdbc.query("select method, status, verified_at from exi_identity_verification where user_id = ? order by method",
                (rs, i) -> new Verification(rs.getString(1), rs.getString(2), ts(rs.getTimestamp(3))), userId);
        List<DeviceTrust> ds = jdbc.query("""
                select d.id, d.name, d.platform, t.score, t.level, t.reasons, d.last_seen_at from device d join exi_device_trust t on t.device_id = d.id
                 where d.user_id = ? and d.revoked_at is null order by d.created_at desc limit 20""",
                (rs, i) -> new DeviceTrust(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getInt(4), rs.getString(5), decode(rs.getString(6)), ts(rs.getTimestamp(7))), userId);
        long open = count("select count(*) from exi_security_incident where user_id = ? and state in ('OPEN','INVESTIGATING')", userId);
        return new TrustView((String) t.get("trust_id"), (String) t.get("country"), (String) t.get("classification"), decode((String) t.get("reasons")),
                (String) t.get("security_status"), Boolean.TRUE.equals(t.get("manual")), created, vs, ds, open, ((Timestamp) t.get("updated_at")).toInstant());
    }

    // ---------------------------------------------------------------- reviewers (platform admins; audited)

    public record AdminTrustView(UUID userId, String displayName, TrustView trust) {}

    /** Look someone up by Trust ID or user id. Needs a reason; every look is audited. */
    @Transactional
    public AdminTrustView adminLookup(AuthenticatedUser me, String trustIdOrUserId, String reason) {
        access.requirePlatform(me);
        String why = SipAdminService.reason(reason);
        UUID userId = resolve(trustIdOrUserId).orElseThrow(() -> ApiException.notFound("Trust ID"));
        refresh(userId);
        audit.record(me.userId(), me.deviceId(), "SIP_TRUST_VIEWED", "user", userId.toString(), "SUCCESS", why);
        String name = jdbc.queryForObject("select display_name from app_user where id = ?", String.class, userId);
        return new AdminTrustView(userId, name, view(userId));
    }

    /** A reviewer's decision. RESTRICTED and SUSPICIOUS by hand need a super admin; "AUTO" hands it back to the rules. */
    @Transactional
    public TrustView setClassification(AuthenticatedUser me, UUID userId, String classification, String reason) {
        String why = SipAdminService.reason(reason);
        boolean auto = "AUTO".equalsIgnoreCase(classification);
        Classification c = auto ? null : Arrays.stream(Classification.values()).filter(x -> x.name().equalsIgnoreCase(classification)).findFirst()
                .orElseThrow(() -> ApiException.badRequest("Unknown classification."));
        if (c == Classification.RESTRICTED || c == Classification.SUSPICIOUS) access.requireSuperAdmin(me); else access.requirePlatform(me);
        if (me.userId().equals(userId)) throw ApiException.badRequest("You can't review your own account.");
        ensure(userId);
        Instant now = clock.instant();
        if (auto) {
            jdbc.update("update exi_trust_identity set manual = false, reviewed_by = ?, reviewed_at = ? where user_id = ?", me.userId(), Timestamp.from(now), userId);
            refresh(userId);
        } else {
            List<Reason> rs = List.of(new Reason("REVIEWER_DECISION", "Set by an ExiWave reviewer: " + why));
            jdbc.update("update exi_trust_identity set classification = ?, reasons = ?, manual = true, reviewed_by = ?, reviewed_at = ?, updated_at = ?, security_status = ? where user_id = ?",
                    c.name(), encode(rs), me.userId(), Timestamp.from(now), Timestamp.from(now), c == Classification.RESTRICTED ? "LOCKED" : "OK", userId);
        }
        audit.record(me.userId(), me.deviceId(), "SIP_TRUST_CLASSIFIED", "user", userId.toString(), "SUCCESS", (auto ? "AUTO" : c.name()) + ": " + why);
        return view(userId);
    }

    /** Is this account restricted by a reviewer? (Used by forwarding limits.) */
    public boolean restricted(UUID userId) {
        return count("select count(*) from exi_trust_identity where user_id = ? and classification = 'RESTRICTED'", userId) > 0;
    }

    public Optional<UUID> resolve(String trustIdOrUserId) {
        if (trustIdOrUserId == null) return Optional.empty();
        String s = trustIdOrUserId.trim();
        try { UUID u = UUID.fromString(s); return count("select count(*) from app_user where id = ?", u) > 0 ? Optional.of(u) : Optional.empty(); }
        catch (IllegalArgumentException ignored) { /* a Trust ID */ }
        if (!TrustIds.valid(s)) return Optional.empty();
        return jdbc.query("select user_id from exi_trust_identity where trust_id = ?", rs -> rs.next() ? Optional.of(rs.getObject(1, UUID.class)) : Optional.<UUID>empty(), s.toUpperCase());
    }

    /** Backfill: give Trust IDs to people who don't have one yet. Returns how many were made. */
    @Transactional
    public int backfill(int batch) {
        List<UUID> ids = jdbc.queryForList("""
                select u.id from app_user u left join exi_trust_identity t on t.user_id = u.id
                 where t.user_id is null and u.state <> 'DELETED' order by u.created_at limit ?""", UUID.class, batch);
        for (UUID id : ids) { ensure(id); refresh(id); }
        return ids.size();
    }

    private void upsertVerification(UUID userId, String method, Instant at) {
        jdbc.update("insert into exi_identity_verification (id, user_id, method, status, verified_at, created_at) values (?,?,?,'VERIFIED',?,?) on conflict (user_id, method) do nothing",
                UUID.randomUUID(), userId, method, Timestamp.from(at), Timestamp.from(at));
    }

    private int count(String sql, Object... args) {
        Integer n = jdbc.queryForObject(sql, Integer.class, args);
        return n == null ? 0 : n;
    }

    static String encode(List<Reason> rs) {
        List<String> parts = new ArrayList<>();
        for (Reason r : rs) parts.add(r.code() + "~" + r.text().replace("|", "/").replace("~", "-"));
        String s = String.join("|", parts);
        return s.length() > 1000 ? s.substring(0, 1000) : s;
    }

    static List<Reason> decode(String s) {
        if (s == null || s.isBlank()) return List.of();
        List<Reason> out = new ArrayList<>();
        for (String p : s.split("\\|")) {
            int i = p.indexOf('~');
            out.add(i < 0 ? new Reason(p, p) : new Reason(p.substring(0, i), p.substring(i + 1)));
        }
        return out;
    }

    private static Instant ts(Timestamp t) { return t == null ? null : t.toInstant(); }
}
