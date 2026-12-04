package com.exiwave.sip;

import com.exiwave.common.audit.AuditService;
import com.exiwave.sip.Sip.DetectionKind;
import com.exiwave.sip.Sip.Reason;
import com.exiwave.sip.Sip.Risk;
import io.micrometer.core.instrument.MeterRegistry;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

/**
 * Records detections, turns serious ones into incidents for reviewers, and tells the account owner when their
 * own account may be at risk (a new-country sign-in, a possible take-over). Nothing here reads message content.
 */
@Service
public class DetectionService {
    private final JdbcTemplate jdbc;
    private final SipPolicies policies;
    private final AuditService audit;
    private final MeterRegistry metrics;
    private final Clock clock;

    public DetectionService(JdbcTemplate jdbc, SipPolicies policies, AuditService audit, MeterRegistry metrics, Clock clock) {
        this.jdbc = jdbc;
        this.policies = policies;
        this.audit = audit;
        this.metrics = metrics;
        this.clock = clock;
    }

    public record Recorded(UUID detectionId, UUID incidentId, boolean duplicate) {}

    /**
     * Record one detection. {@code subjectId} makes it idempotent (a second server, or a retried job, gets
     * {@code duplicate = true} and nothing changes). From the "open incidents from" level (default HIGH) it opens or joins an incident.
     */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public Recorded record(Sip.Product product, DetectionKind kind, UUID userId, String subjectType, String subjectId,
                           DetectionRules.Result result, String policyKey) {
        if (!result.found()) return new Recorded(null, null, false);
        SipPolicies.Policy p = policies.get(product, policyKey);
        if (!p.enabled()) return new Recorded(null, null, false);
        Instant now = clock.instant();
        UUID id = UUID.randomUUID();
        String country = userId == null ? null : jdbc.query("select country from exi_trust_identity where user_id = ?", rs -> rs.next() ? rs.getString(1) : null, userId);
        int n = jdbc.update("""
                insert into exi_detection_event (id, product, kind, user_id, subject_type, subject_id, risk_level, rule_codes, explanation, mode, country, created_at)
                values (?,?,?,?,?,?,?,?,?,?,?,?) on conflict do nothing""",
                id, product.name(), kind.name(), userId, subjectType, subjectId, result.risk().name(), cut(Reason.codes(result.reasons()), 300),
                cut(Reason.texts(result.reasons()), 1000), p.enforcing() ? "ENFORCE" : "OBSERVE", country, Timestamp.from(now));
        if (n == 0) return new Recorded(null, null, true);
        metrics.counter("exiwave.sip.detections", "kind", kind.name(), "risk", result.risk().name()).increment();
        UUID incident = null;
        Risk incidentFrom = Risk.of(policies.get(product, "notifications").text("alertAdminsAtLeast").isBlank() ? "HIGH" : policies.get(product, "notifications").text("alertAdminsAtLeast"));
        if (result.risk().atLeast(incidentFrom)) {
            incident = openOrJoinIncident(product, kind, userId, result, now);
            jdbc.update("update exi_detection_event set incident_id = ? where id = ?", incident, id);
        }
        if (userId != null) {
            bumpReputation(userId, result.risk(), now);
            if (policies.get(product, "notifications").flag("alertUser") && tellOwner(kind) && wantsAlerts(userId)) {
                alert(userId, incident, result.risk(), "SIP_" + kind.name(), ownerMessage(kind, result), now);
            }
        }
        return new Recorded(id, incident, false);
    }

    /** The owner can turn security alerts off (Security centre). Default on. */
    boolean wantsAlerts(UUID userId) {
        Boolean g = jdbc.query("select granted from exi_user_consent where user_id = ? and purpose = 'SECURITY_ALERTS' order by created_at desc limit 1",
                rs -> rs.next() ? rs.getBoolean(1) : null, userId);
        return g == null || g;
    }

    /** Kinds that are about the account owner's own safety (they should hear about them). */
    static boolean tellOwner(DetectionKind kind) {
        return kind == DetectionKind.LOGIN_ANOMALY || kind == DetectionKind.ACCOUNT_TAKEOVER;
    }

    static String ownerMessage(DetectionKind kind, DetectionRules.Result r) {
        String why = Reason.texts(r.reasons());
        return switch (kind) {
            case LOGIN_ANOMALY -> cut("New sign-in to your account. " + why + " If this wasn't you, sign that device out in Linked devices and set a two-step PIN.", 500);
            case ACCOUNT_TAKEOVER -> cut("Unusual activity on your account. " + why + " If this wasn't you, sign out other devices now.", 500);
            default -> cut(why, 500);
        };
    }

    private UUID openOrJoinIncident(Sip.Product product, DetectionKind kind, UUID userId, DetectionRules.Result r, Instant now) {
        Optional<UUID> open = jdbc.query("""
                select id from exi_security_incident where product = ? and kind = ? and coalesce(user_id::text, '') = coalesce(?::text, '')
                   and state in ('OPEN','INVESTIGATING') and created_at > ? order by created_at desc limit 1""",
                rs -> rs.next() ? Optional.of(rs.getObject(1, UUID.class)) : Optional.<UUID>empty(),
                product.name(), kind.name(), userId == null ? null : userId.toString(), Timestamp.from(now.minus(Duration.ofDays(7))));
        if (open.isPresent()) {
            jdbc.update("""
                    update exi_security_incident set severity = case when ? = 'CRITICAL' then 'CRITICAL' else severity end,
                           summary = left(summary || ' ' || ?, 2000), updated_at = ?, version = version + 1 where id = ?""",
                    r.risk().name(), Reason.texts(r.reasons()), Timestamp.from(now), open.get());
            return open.get();
        }
        UUID id = UUID.randomUUID();
        jdbc.update("""
                insert into exi_security_incident (id, product, kind, severity, state, user_id, title, summary, created_at, updated_at)
                values (?,?,?,?, 'OPEN', ?,?,?,?,?)""",
                id, product.name(), kind.name(), r.risk().name(), userId, cut(title(kind), 200), cut(Reason.texts(r.reasons()), 2000), Timestamp.from(now), Timestamp.from(now));
        audit.record(null, null, "SIP_INCIDENT_OPENED", "incident", id.toString(), "SUCCESS", kind.name() + " " + r.risk().name());
        return id;
    }

    static String title(DetectionKind kind) {
        return switch (kind) {
            case SPAM -> "Possible spam account";
            case SCAM -> "Possible scam";
            case PHISHING -> "Possible phishing";
            case IMPERSONATION -> "Possible impersonation";
            case BULK_FORWARDING -> "Mass forwarding";
            case ACCOUNT_TAKEOVER -> "Possible account take-over";
            case LOGIN_ANOMALY -> "Unusual sign-in";
            case SUSPICIOUS_URL -> "Suspicious link circulating";
            case FRAUD -> "Reported fraud";
        };
    }

    public void alert(UUID userId, UUID incidentId, Risk level, String code, String message, Instant now) {
        jdbc.update("insert into exi_security_alert (id, user_id, incident_id, level, code, message, created_at) values (?,?,?,?,?,?,?)",
                UUID.randomUUID(), userId, incidentId, level.name(), cut(code, 40), cut(message, 500), Timestamp.from(now));
    }

    private void bumpReputation(UUID userId, Risk risk, Instant now) {
        int penalty = switch (risk) { case LOW -> 0; case MEDIUM -> 3; case HIGH -> 10; case CRITICAL -> 25; };
        jdbc.update("""
                insert into exi_sender_reputation (user_id, score, detections_30d, reasons, updated_at) values (?, greatest(0, 50 - ?), 1, '', ?)
                on conflict (user_id) do update set score = greatest(0, exi_sender_reputation.score - ?), detections_30d = exi_sender_reputation.detections_30d + 1, updated_at = ?""",
                userId, penalty, Timestamp.from(now), penalty, Timestamp.from(now));
    }

    public List<java.util.Map<String, Object>> alertsFor(UUID userId, int limit) {
        return jdbc.queryForList("select id, level, code, message, created_at as \"createdAt\", seen_at as \"seenAt\" from exi_security_alert where user_id = ? order by created_at desc limit ?", userId, limit);
    }

    public boolean markSeen(UUID userId, UUID alertId) {
        return jdbc.update("update exi_security_alert set seen_at = ? where id = ? and user_id = ? and seen_at is null", Timestamp.from(clock.instant()), alertId, userId) > 0;
    }

    static String cut(String s, int max) { return s == null ? "" : s.length() > max ? s.substring(0, max) : s; }
}
