package com.exiwave.sip;

import com.exiwave.common.audit.AuditService;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.connect.access.ConnectAccess;
import com.exiwave.connect.integration.SecretCipher;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

/**
 * Super Admin side of EXI-SIP: the dashboard, incidents, detections, the report queue, policies (the
 * configuration wizard) and retention. Every read of personal data needs a platform role; every change needs a
 * reason and is written to the audit log. ExiWave only.
 */
@Service
public class SipAdminService {
    static final Sip.Product PRODUCT = Sip.Product.EXIWAVE;
    private static final Pattern CC = Pattern.compile("[A-Z]{2}");
    private static final Set<String> RETENTION_KEYS = Set.of("detection_events", "security_alerts", "fingerprints", "incidents", "forward_events", "login_events");
    /** Only choices that change something: alerts to the owner, and reviewers reading shared report messages. */
    private static final Set<String> CONSENTS = Set.of("REPORT_CONTENT_REVIEW", "SECURITY_ALERTS");

    private final JdbcTemplate jdbc;
    private final ConnectAccess access;
    private final AuditService audit;
    private final SipPolicies policies;
    private final ForwardIntelService forwards;
    private final SecretCipher cipher;
    private final RateLimiter rateLimiter;
    private final Clock clock;

    public SipAdminService(JdbcTemplate jdbc, ConnectAccess access, AuditService audit, SipPolicies policies, ForwardIntelService forwards,
                           SecretCipher cipher, RateLimiter rateLimiter, Clock clock) {
        this.jdbc = jdbc;
        this.access = access;
        this.audit = audit;
        this.policies = policies;
        this.forwards = forwards;
        this.cipher = cipher;
        this.rateLimiter = rateLimiter;
        this.clock = clock;
    }

    /** A reviewer's reason: at least 10 characters, no control characters, at most 300. */
    public static String reason(String reason) {
        String r = reason == null ? "" : reason.replaceAll("\\p{Cntrl}", " ").trim();
        if (r.length() < 10) throw ApiException.badRequest("Give a reason (at least 10 characters) — it is recorded in the audit log.");
        return r.length() > 300 ? r.substring(0, 300) : r;
    }

    // ── filters shared by the dashboard and lists ─────────────────────────────────────────────────────────
    public record Filter(int days, String country, String risk, String kind) {
        public static Filter of(Integer days, String country, String risk, String kind) {
            int d = days == null ? 7 : Math.max(1, Math.min(days, 365));
            String c = country == null || country.isBlank() ? null : country.trim().toUpperCase(Locale.ROOT);
            if (c != null && !CC.matcher(c).matches()) throw ApiException.badRequest("Country must be a 2-letter code.");
            String r = risk == null || risk.isBlank() ? null : Sip.Risk.of(risk).name();
            String k = null;
            if (kind != null && !kind.isBlank()) {
                try { k = Sip.DetectionKind.valueOf(kind.trim().toUpperCase(Locale.ROOT)).name(); }
                catch (IllegalArgumentException e) { throw ApiException.badRequest("Unknown detection kind."); }
            }
            return new Filter(d, c, r, k);
        }
    }

    // ── dashboard ────────────────────────────────────────────────────────────────────────────────────────
    public record Dashboard(Instant since, Map<String, Long> totals, List<Map<String, Object>> byKind, List<Map<String, Object>> byRisk,
                            List<Map<String, Object>> byCountry, List<Map<String, Object>> byDay, Map<String, Long> trust,
                            List<Map<String, Object>> topFingerprints, Map<String, Object> mode) {}

    @Transactional(readOnly = true)
    public Dashboard dashboard(AuthenticatedUser me, Filter f) {
        access.requirePlatform(me);
        Instant since = clock.instant().minus(Duration.ofDays(f.days()));
        Timestamp t = Timestamp.from(since);
        String where = " where product = 'EXIWAVE' and created_at > ? and (cast(? as varchar) is null or country = cast(? as varchar))"
                + " and (cast(? as varchar) is null or risk_level = cast(? as varchar)) and (cast(? as varchar) is null or kind = cast(? as varchar))";
        Object[] a = {t, f.country(), f.country(), f.risk(), f.risk(), f.kind(), f.kind()};
        Map<String, Long> totals = new LinkedHashMap<>();
        totals.put("detections", n("select count(*) from exi_detection_event" + where, a));
        totals.put("highOrCritical", n("select count(*) from exi_detection_event" + where + " and risk_level in ('HIGH','CRITICAL')", a));
        totals.put("openIncidents", n("select count(*) from exi_security_incident where product = 'EXIWAVE' and state in ('OPEN','INVESTIGATING')"));
        totals.put("newIncidents", n("select count(*) from exi_security_incident where product = 'EXIWAVE' and created_at > ?", t));
        totals.put("openReports", n("select count(*) from abuse_report where state = 'OPEN'"));
        totals.put("reportsInPeriod", n("select count(*) from abuse_report where created_at > ?", t));
        totals.put("alertsSent", n("select count(*) from exi_security_alert where created_at > ?", t));
        totals.put("forwards", n("select count(*) from forward_event where created_at > ?", t));
        totals.put("riskyFingerprints", n("select count(*) from exi_message_fingerprint where product = 'EXIWAVE' and last_seen_at > ? and risk_level in ('HIGH','CRITICAL')", t));
        totals.put("blockedLinks", n("select count(*) from exi_url_reputation where verdict in ('MALICIOUS','SUSPICIOUS') and (expires_at is null or expires_at > now())"));
        totals.put("signIns", n("select count(*) from login_event where created_at > ?", t));
        List<Map<String, Object>> byKind = jdbc.queryForList("select kind, count(*) as count from exi_detection_event" + where + " group by kind order by count desc", a);
        List<Map<String, Object>> byRisk = jdbc.queryForList("select risk_level as risk, count(*) as count from exi_detection_event" + where + " group by risk_level", a);
        List<Map<String, Object>> byCountry = jdbc.queryForList("select coalesce(country, '??') as country, count(*) as count from exi_detection_event" + where + " group by country order by count desc limit 20", a);
        List<Map<String, Object>> byDay = jdbc.queryForList("select to_char(date_trunc('day', created_at at time zone 'Asia/Kolkata'), 'YYYY-MM-DD') as day, count(*) as count from exi_detection_event" + where + " group by 1 order by 1", a);
        Map<String, Long> trust = new LinkedHashMap<>();
        for (Sip.Classification c : Sip.Classification.values()) trust.put(c.name(), 0L);
        jdbc.query("select classification, count(*) from exi_trust_identity where (cast(? as varchar) is null or country = cast(? as varchar)) group by classification",
                rs -> { trust.put(rs.getString(1), rs.getLong(2)); }, f.country(), f.country());
        // Fingerprints are opaque hashes: the dashboard shows only how far a message travelled, never what it says.
        List<Map<String, Object>> top = jdbc.queryForList("""
                select id, left(fp, 10) as "fpShort", forward_count as "forwards", distinct_forwarders as "forwarders", report_count as "reports",
                       url_flagged as "linkFlagged", risk_level as "risk", reasons, last_seen_at as "lastSeenAt"
                  from exi_message_fingerprint where product = 'EXIWAVE' and last_seen_at > ? order by forward_count desc limit 10""", t);
        Map<String, Object> mode = new LinkedHashMap<>();
        for (SipPolicies.Def d : SipPolicies.DEFAULTS) {
            SipPolicies.Policy p = policies.get(PRODUCT, d.key());
            mode.put(d.key(), !p.enabled() ? "OFF" : p.settings().containsKey("mode") && !p.text("mode").matches("ALL|ALLOW|BLOCK") ? p.text("mode") : "ON");
        }
        return new Dashboard(since, totals, byKind, byRisk, byCountry, byDay, trust, top, mode);
    }

    // ── detections ───────────────────────────────────────────────────────────────────────────────────────
    @Transactional(readOnly = true)
    public List<Map<String, Object>> detections(AuthenticatedUser me, Filter f, int limit) {
        access.requirePlatform(me);
        Timestamp t = Timestamp.from(clock.instant().minus(Duration.ofDays(f.days())));
        return jdbc.queryForList("""
                select d.id, d.kind, d.risk_level as risk, d.rule_codes as "ruleCodes", d.explanation, d.mode, d.country, d.subject_type as "subjectType",
                       d.incident_id as "incidentId", d.user_id as "userId", t.trust_id as "trustId", d.created_at as "createdAt"
                  from exi_detection_event d left join exi_trust_identity t on t.user_id = d.user_id
                 where d.product = 'EXIWAVE' and d.created_at > ? and (cast(? as varchar) is null or d.country = cast(? as varchar))
                   and (cast(? as varchar) is null or d.risk_level = cast(? as varchar)) and (cast(? as varchar) is null or d.kind = cast(? as varchar))
                 order by d.created_at desc limit ?""",
                t, f.country(), f.country(), f.risk(), f.risk(), f.kind(), f.kind(), Math.max(1, Math.min(limit, 500)));
    }

    // ── incidents ────────────────────────────────────────────────────────────────────────────────────────
    @Transactional(readOnly = true)
    public List<Map<String, Object>> incidents(AuthenticatedUser me, String state, int limit) {
        access.requirePlatform(me);
        String s = state == null || state.isBlank() ? null : Sip.IncidentState.valueOf(state.trim().toUpperCase(Locale.ROOT)).name();
        return jdbc.queryForList("""
                select i.id, i.kind, i.severity, i.state, i.title, i.summary, i.assignee_id as "assigneeId", i.user_id as "userId", t.trust_id as "trustId",
                       (select count(*) from exi_detection_event d where d.incident_id = i.id) as detections, i.created_at as "createdAt", i.updated_at as "updatedAt", i.version
                  from exi_security_incident i left join exi_trust_identity t on t.user_id = i.user_id
                 where i.product = 'EXIWAVE' and (cast(? as varchar) is null or i.state = cast(? as varchar))
                 order by case i.severity when 'CRITICAL' then 0 when 'HIGH' then 1 when 'MEDIUM' then 2 else 3 end, i.created_at desc limit ?""",
                s, s, Math.max(1, Math.min(limit, 500)));
    }

    public record IncidentDetail(Map<String, Object> incident, List<Map<String, Object>> detections) {}

    @Transactional(readOnly = true)
    public IncidentDetail incident(AuthenticatedUser me, UUID id) {
        access.requirePlatform(me);
        List<Map<String, Object>> rows = jdbc.queryForList("""
                select i.id, i.kind, i.severity, i.state, i.title, i.summary, i.resolution, i.assignee_id as "assigneeId", i.user_id as "userId",
                       t.trust_id as "trustId", t.classification, i.created_at as "createdAt", i.updated_at as "updatedAt", i.resolved_at as "resolvedAt", i.version
                  from exi_security_incident i left join exi_trust_identity t on t.user_id = i.user_id where i.id = ? and i.product = 'EXIWAVE'""", id);
        if (rows.isEmpty()) throw ApiException.notFound("Incident");
        List<Map<String, Object>> det = jdbc.queryForList("""
                select id, kind, risk_level as risk, rule_codes as "ruleCodes", explanation, mode, country, created_at as "createdAt"
                  from exi_detection_event where incident_id = ? order by created_at desc limit 200""", id);
        return new IncidentDetail(rows.get(0), det);
    }

    public record IncidentUpdate(String state, Boolean assignToMe, String resolution, String reason, Long version) {}

    @Transactional
    public IncidentDetail updateIncident(AuthenticatedUser me, UUID id, IncidentUpdate req) {
        access.requirePlatform(me);
        String why = reason(req.reason());
        Map<String, Object> cur = jdbc.query("select state, version from exi_security_incident where id = ? and product = 'EXIWAVE' for update",
                rs -> rs.next() ? Map.<String, Object>of("state", rs.getString(1), "version", rs.getLong(2)) : null, id);
        if (cur == null) throw ApiException.notFound("Incident");
        if (req.version() != null && req.version() != (long) cur.get("version")) throw ApiException.conflict("Someone else changed this incident — reload it.");
        String state = req.state() == null || req.state().isBlank() ? (String) cur.get("state") : parseState(req.state());
        boolean closing = state.equals("RESOLVED") || state.equals("DISMISSED");
        String resolution = req.resolution() == null ? null : DetectionService.cut(req.resolution().replaceAll("\\p{Cntrl}", " ").trim(), 1000);
        if (closing && (resolution == null || resolution.isBlank())) resolution = why;
        Instant now = clock.instant();
        jdbc.update("""
                update exi_security_incident set state = ?, resolution = coalesce(?, resolution),
                       assignee_id = case when ? then ? else assignee_id end,
                       resolved_at = case when ? then coalesce(resolved_at, ?) else null end, updated_at = ?, version = version + 1 where id = ?""",
                state, resolution, Boolean.TRUE.equals(req.assignToMe()), me.userId(), closing, Timestamp.from(now), Timestamp.from(now), id);
        audit.record(me.userId(), me.deviceId(), "SIP_INCIDENT_UPDATED", "incident", id.toString(), "SUCCESS", cur.get("state") + "->" + state + " | " + why);
        return incident(me, id);
    }

    static String parseState(String s) {
        try { return Sip.IncidentState.valueOf(s.trim().toUpperCase(Locale.ROOT)).name(); }
        catch (IllegalArgumentException e) { throw ApiException.badRequest("Unknown incident state."); }
    }

    // ── reports (the moderation queue) ───────────────────────────────────────────────────────────────────
    public record EvidenceRequest(String text, boolean consent, String epoch, String fingerprint) {}

    /**
     * The reporter may attach the text of what they're reporting — it is end-to-end encrypted, so this is the ONLY
     * way reviewers ever see content, and only with the reporter's explicit consent. Stored encrypted.
     */
    @Transactional
    public Map<String, Object> attachEvidence(AuthenticatedUser me, UUID reportId, EvidenceRequest req) {
        rateLimiter.check("sip:evidence:" + me.userId(), 30, Duration.ofDays(1));
        UUID reporter = jdbc.query("select reporter_id from abuse_report where id = ?", rs -> rs.next() ? rs.getObject(1, UUID.class) : null, reportId);
        if (reporter == null || !reporter.equals(me.userId())) throw ApiException.notFound("Report");
        boolean storedText = false;
        String text = req.text() == null ? "" : req.text().trim();
        if (!text.isEmpty()) {
            if (!req.consent()) throw ApiException.badRequest("Tick the box to share this message with ExiWave's safety team.");
            if (!cipher.available()) throw new ApiException(com.exiwave.common.error.ErrorCode.DEPENDENCY_UNAVAILABLE, "Evidence can't be stored securely right now.");
            if (text.length() > 4000) text = text.substring(0, 4000);
            jdbc.update("update abuse_report set evidence_cipher = ?, evidence_consent = true where id = ?", cipher.encrypt(text), reportId);
            recordConsent(me.userId(), "REPORT_CONTENT_REVIEW", true);
            storedText = true;
        }
        boolean linked = false;
        if (req.fingerprint() != null && req.epoch() != null) {
            UUID fp = forwards.fingerprintId(PRODUCT, req.epoch(), req.fingerprint());
            if (fp != null) {
                int n = jdbc.update("update abuse_report set fingerprint_id = ? where id = ? and fingerprint_id is null", fp, reportId);
                if (n > 0) { forwards.reported(fp); linked = true; }
            }
        }
        audit.record(me.userId(), me.deviceId(), "SIP_REPORT_EVIDENCE", "report", reportId.toString(), "SUCCESS", "text=" + storedText + " fingerprint=" + linked);
        return Map.of("evidenceStored", storedText, "linkedToForward", linked);
    }

    @Transactional(readOnly = true)
    public List<Map<String, Object>> reports(AuthenticatedUser me, String state, int limit) {
        access.requirePlatform(me);
        String s = state == null || state.isBlank() ? "OPEN" : state.trim().toUpperCase(Locale.ROOT);
        if (!s.matches("OPEN|REVIEWED|DISMISSED|ACTIONED")) throw ApiException.badRequest("Unknown state.");
        return jdbc.queryForList("""
                select r.id, r.category, r.note, r.state, r.created_at as "createdAt", r.reported_user_id as "reportedUserId", r.group_id as "groupId",
                       r.channel_id as "channelId", r.status_id as "statusId", t.trust_id as "reportedTrustId", t.classification as "reportedClassification",
                       (r.evidence_cipher is not null) as "hasEvidence", r.fingerprint_id is not null as "isForward", f.forward_count as "forwardCount",
                       (select count(*) from abuse_report o where o.reported_user_id = r.reported_user_id and o.created_at > now() - interval '30 days') as "reports30d",
                       r.decision, r.reviewed_at as "reviewedAt"
                  from abuse_report r left join exi_trust_identity t on t.user_id = r.reported_user_id
                  left join exi_message_fingerprint f on f.id = r.fingerprint_id
                 where r.state = ? order by r.created_at asc limit ?""", s, Math.max(1, Math.min(limit, 500)));
    }

    /** Opening shared evidence is a separate, audited step with a reason. */
    @Transactional
    public Map<String, Object> evidence(AuthenticatedUser me, UUID reportId, String reason) {
        access.requirePlatform(me);
        String why = reason(reason);
        Map<String, Object> r = jdbc.query("select evidence_cipher, evidence_consent from abuse_report where id = ?",
                rs -> rs.next() ? java.util.Collections.<String, Object>unmodifiableMap(new java.util.HashMap<>(Map.of("c", rs.getString(1) == null ? "" : rs.getString(1), "ok", rs.getBoolean(2)))) : null, reportId);
        if (r == null) throw ApiException.notFound("Report");
        String c = (String) r.get("c");
        if (c.isEmpty() || !Boolean.TRUE.equals(r.get("ok"))) return Map.of("text", "", "shared", false);
        audit.record(me.userId(), me.deviceId(), "SIP_EVIDENCE_VIEWED", "report", reportId.toString(), "SUCCESS", why);
        return Map.of("text", cipher.decrypt(c), "shared", true);
    }

    public record ReportDecision(String state, String decision, String reason) {}

    @Transactional
    public Map<String, Object> decide(AuthenticatedUser me, UUID reportId, ReportDecision req) {
        access.requirePlatform(me);
        String why = reason(req.reason());
        String state = req.state() == null ? "" : req.state().trim().toUpperCase(Locale.ROOT);
        if (!state.matches("REVIEWED|DISMISSED|ACTIONED|OPEN")) throw ApiException.badRequest("Unknown state.");
        String decision = DetectionService.cut(req.decision() == null ? why : req.decision().replaceAll("\\p{Cntrl}", " ").trim(), 300);
        int n = jdbc.update("update abuse_report set state = ?, decision = ?, reviewed_by = ?, reviewed_at = ? where id = ?",
                state, decision, me.userId(), Timestamp.from(clock.instant()), reportId);
        if (n == 0) throw ApiException.notFound("Report");
        audit.record(me.userId(), me.deviceId(), "SIP_REPORT_DECIDED", "report", reportId.toString(), "SUCCESS", state + " | " + why);
        return Map.of("id", reportId, "state", state);
    }

    // ── policies (configuration wizard) ──────────────────────────────────────────────────────────────────
    @Transactional(readOnly = true)
    public List<SipPolicies.PolicyView> policies(AuthenticatedUser me) {
        access.requirePlatform(me);
        return policies.list(PRODUCT);
    }

    public record PolicySave(boolean enabled, Map<String, Object> settings, String reason) {}

    @Transactional
    public List<SipPolicies.PolicyView> savePolicy(AuthenticatedUser me, String key, PolicySave req) {
        access.requireSuperAdmin(me);
        String why = reason(req.reason());
        int v = policies.save(PRODUCT, key, req.enabled(), req.settings(), me.userId());
        audit.record(me.userId(), me.deviceId(), "SIP_POLICY_SAVED", "sip-policy", key, "SUCCESS", "v" + v + " enabled=" + req.enabled() + " | " + why);
        return policies.list(PRODUCT);
    }

    @Transactional
    public List<SipPolicies.PolicyView> resetPolicy(AuthenticatedUser me, String key, String reason) {
        access.requireSuperAdmin(me);
        String why = reason(reason);
        policies.reset(PRODUCT, key);
        audit.record(me.userId(), me.deviceId(), "SIP_POLICY_RESET", "sip-policy", key, "SUCCESS", why);
        return policies.list(PRODUCT);
    }

    // ── retention ────────────────────────────────────────────────────────────────────────────────────────
    @Transactional(readOnly = true)
    public List<Map<String, Object>> retention(AuthenticatedUser me) {
        access.requirePlatform(me);
        return jdbc.queryForList("select table_key as \"key\", days, updated_at as \"updatedAt\" from exi_data_retention_policy order by table_key");
    }

    @Transactional
    public List<Map<String, Object>> saveRetention(AuthenticatedUser me, Map<String, Integer> days, String reason) {
        access.requireSuperAdmin(me);
        String why = reason(reason);
        if (days == null || days.isEmpty()) throw ApiException.badRequest("Nothing to save.");
        for (Map.Entry<String, Integer> e : days.entrySet()) {
            if (!RETENTION_KEYS.contains(e.getKey())) throw ApiException.badRequest("Unknown data type: " + e.getKey());
            if (e.getValue() == null || e.getValue() < 7 || e.getValue() > 3650) throw ApiException.badRequest("Keep data between 7 and 3650 days.");
        }
        Instant now = clock.instant();
        for (Map.Entry<String, Integer> e : days.entrySet()) {
            jdbc.update("update exi_data_retention_policy set days = ?, updated_by = ?, updated_at = ? where table_key = ?", e.getValue(), me.userId(), Timestamp.from(now), e.getKey());
        }
        audit.record(me.userId(), me.deviceId(), "SIP_RETENTION_SAVED", "sip-retention", "all", "SUCCESS", days + " | " + why);
        return retention(me);
    }

    // ── audit trail of security actions ──────────────────────────────────────────────────────────────────
    @Transactional(readOnly = true)
    public List<Map<String, Object>> auditLog(AuthenticatedUser me, int limit) {
        access.requireSuperAdmin(me);
        return jdbc.queryForList("""
                select occurred_at as "at", actor_user_id as "actorUserId", action, target_type as "targetType", target_id as "targetId", outcome, metadata
                  from audit_event where action like 'SIP\\_%' escape '\\' or action in ('TRACE_PERSON_VIEWED','TRACE_FORWARD_VIEWED')
                 order by occurred_at desc limit ?""", Math.max(1, Math.min(limit, 500)));
    }

    // ── consents (the person's own choices) ──────────────────────────────────────────────────────────────
    @Transactional(readOnly = true)
    public Map<String, Boolean> consents(UUID userId) {
        Map<String, Boolean> out = new LinkedHashMap<>();
        for (String p : List.of("SECURITY_ALERTS", "REPORT_CONTENT_REVIEW")) out.put(p, p.equals("SECURITY_ALERTS"));
        jdbc.query("select distinct on (purpose) purpose, granted from exi_user_consent where user_id = ? order by purpose, created_at desc",
                rs -> { if (out.containsKey(rs.getString(1))) out.put(rs.getString(1), rs.getBoolean(2)); }, userId);
        return out;
    }

    @Transactional
    public Map<String, Boolean> setConsent(UUID userId, String purpose, boolean granted) {
        String p = purpose == null ? "" : purpose.trim().toUpperCase(Locale.ROOT);
        if (!CONSENTS.contains(p)) throw ApiException.badRequest("Unknown consent.");
        rateLimiter.check("sip:consent:" + userId, 60, Duration.ofHours(1));
        recordConsent(userId, p, granted);
        // Withdrawing: messages shared with reports nobody has reviewed yet are deleted.
        if (p.equals("REPORT_CONTENT_REVIEW") && !granted) {
            jdbc.update("update abuse_report set evidence_cipher = null, evidence_consent = false where reporter_id = ? and state = 'OPEN' and evidence_cipher is not null", userId);
        }
        return consents(userId);
    }

    void recordConsent(UUID userId, String purpose, boolean granted) {
        jdbc.update("insert into exi_user_consent (id, user_id, purpose, version, granted, created_at) values (?,?,?,1,?,?)",
                UUID.randomUUID(), userId, purpose, granted, Timestamp.from(clock.instant()));
    }

    private long n(String sql, Object... args) {
        Long v = jdbc.queryForObject(sql, Long.class, args);
        return v == null ? 0 : v;
    }

    static List<String> countries(List<String> in) {
        List<String> out = new ArrayList<>();
        for (String s : in) { String c = s.trim().toUpperCase(Locale.ROOT); if (CC.matcher(c).matches() && !out.contains(c)) out.add(c); }
        return out;
    }
}
