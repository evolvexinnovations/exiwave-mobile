package com.exiwave.sip;

import com.exiwave.sip.Sip.DetectionKind;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Background checks over data the server already holds (sign-ins, message METADATA, profile names): no hooks in
 * the messaging path, so sending never slows down. Each job takes a Postgres advisory lock, so with several servers
 * only one runs it; detections are also idempotent per subject.
 */
@Component
public class SipJobs {
    private static final Logger log = LoggerFactory.getLogger(SipJobs.class);
    private final JdbcTemplate jdbc;
    private final TransactionTemplate tx;
    private final SipPolicies policies;
    private final DetectionService detections;
    private final TrustService trust;
    private final Clock clock;
    private final boolean enabled;

    public SipJobs(JdbcTemplate jdbc, TransactionTemplate tx, SipPolicies policies, DetectionService detections, TrustService trust, Clock clock,
                   @Value("${exiwave.sip.jobs-enabled:true}") boolean enabled) {
        this.jdbc = jdbc;
        this.tx = tx;
        this.policies = policies;
        this.detections = detections;
        this.trust = trust;
        this.clock = clock;
        this.enabled = enabled;
    }

    @Scheduled(fixedDelayString = "${exiwave.sip.login-scan:PT1M}", initialDelayString = "PT40S")
    public void loginScanJob() { if (enabled) locked(91001, () -> scanLogins(Duration.ofMinutes(10))); }

    @Scheduled(fixedDelayString = "${exiwave.sip.spam-scan:PT5M}", initialDelayString = "PT70S")
    public void spamScanJob() { if (enabled) locked(91002, this::scanSpam); }

    @Scheduled(fixedDelayString = "${exiwave.sip.profile-scan:PT10M}", initialDelayString = "PT90S")
    public void profileScanJob() { if (enabled) locked(91003, () -> scanProfiles(Duration.ofMinutes(30))); }

    @Scheduled(fixedDelayString = "${exiwave.sip.report-scan:PT10M}", initialDelayString = "PT100S")
    public void reportScanJob() { if (enabled) locked(91006, this::scanReports); }

    @Scheduled(fixedDelayString = "${exiwave.sip.backfill:PT10M}", initialDelayString = "PT2M")
    public void backfillJob() { if (enabled) locked(91004, () -> trust.backfill(500)); }

    @Scheduled(cron = "${exiwave.sip.retention-cron:0 30 2 * * *}", zone = "Asia/Kolkata")
    public void retentionJob() { if (enabled) locked(91005, this::purge); }

    private void locked(long key, Runnable work) {
        try {
            tx.executeWithoutResult(s -> {
                Boolean got = jdbc.queryForObject("select pg_try_advisory_xact_lock(?)", Boolean.class, key);
                if (Boolean.TRUE.equals(got)) work.run();
            });
        } catch (RuntimeException e) {
            log.warn("sip job {} failed: {}", key, e.getClass().getSimpleName());
        }
    }

    /** New-country, impossible-travel and many-new-devices checks on recent sign-ins. Returns detections made. */
    public int scanLogins(Duration window) {
        SipPolicies.Policy p = policies.get(Sip.Product.EXIWAVE, "login_anomaly");
        if (!p.enabled()) return 0;
        Instant now = clock.instant();
        int made = 0;
        List<Map<String, Object>> rows = jdbc.queryForList("""
                select l.id, l.user_id, l.device_id, l.country, l.created_at from login_event l
                 where l.created_at > ? and not exists (select 1 from exi_detection_event d where d.kind = 'LOGIN_ANOMALY' and d.subject_type = 'login' and d.subject_id = l.id::text)
                 order by l.created_at limit 2000""", Timestamp.from(now.minus(window)));
        for (Map<String, Object> r : rows) {
            UUID userId = (UUID) r.get("user_id");
            UUID deviceId = (UUID) r.get("device_id");
            Instant at = ((Timestamp) r.get("created_at")).toInstant();
            List<DetectionRules.PastLogin> past = jdbc.query("select country, created_at, device_id from login_event where user_id = ? and created_at < ? order by created_at desc limit 50",
                    (rs, i) -> new DetectionRules.PastLogin(rs.getString(1), rs.getTimestamp(2).toInstant(), deviceId != null && deviceId.equals(rs.getObject(3, UUID.class))), userId, Timestamp.from(at));
            boolean newDevice = deviceId != null && past.stream().noneMatch(DetectionRules.PastLogin::sameDevice);
            Integer devicesToday = jdbc.queryForObject("select count(*) from device where user_id = ? and created_at > ?", Integer.class, userId, Timestamp.from(at.minus(Duration.ofHours(24))));
            DetectionRules.Result res = DetectionRules.loginAnomaly((String) r.get("country"), at, newDevice, past, p.num("impossibleTravelHours"),
                    devicesToday == null ? 0 : devicesToday, Math.max(1, p.num("newDevicesPerDay")));
            if (!res.found()) continue;
            boolean onlyNewCountry = res.reasons().stream().allMatch(x -> x.code().equals("NEW_COUNTRY"));
            if (onlyNewCountry && !p.flag("alertUserOnNewCountry")) continue;
            if (!detections.record(Sip.Product.EXIWAVE, DetectionKind.LOGIN_ANOMALY, userId, "login", r.get("id").toString(), res, "login_anomaly").duplicate()) made++;
        }
        return made;
    }

    /** New accounts sending direct messages to many people who never saved them as a contact. */
    public int scanSpam() {
        SipPolicies.Policy p = policies.get(Sip.Product.EXIWAVE, "spam");
        if (!p.enabled()) return 0;
        Instant now = clock.instant();
        int threshold = DetectionRules.scaled(Math.max(1, p.num("distinctStrangersPerHour")), p.text("sensitivity"));
        int newDays = Math.max(1, p.num("newAccountDays"));
        List<Map<String, Object>> rows = jdbc.queryForList("""
                select e.sender_id, u.created_at, count(distinct e.recipient_user_id) as strangers
                  from message_envelope e join app_user u on u.id = e.sender_id
                 where e.conversation_type = 'DIRECT' and e.content_type not in ('receipt', 'key-exchange') and e.created_at > ? and u.created_at > ? and e.recipient_user_id <> e.sender_id
                   and not exists (select 1 from contact c where c.owner_id = e.recipient_user_id and c.contact_user_id = e.sender_id)
                 group by e.sender_id, u.created_at having count(distinct e.recipient_user_id) >= ?""",
                Timestamp.from(now.minus(Duration.ofHours(1))), Timestamp.from(now.minus(Duration.ofDays(newDays))), threshold);
        int made = 0;
        for (Map<String, Object> r : rows) {
            UUID sender = (UUID) r.get("sender_id");
            long age = Duration.between(((Timestamp) r.get("created_at")).toInstant(), now).toDays();
            DetectionRules.Result res = DetectionRules.spam(age, newDays, ((Number) r.get("strangers")).intValue(), threshold);
            if (res.found() && !detections.record(Sip.Product.EXIWAVE, DetectionKind.SPAM, sender, "user-hour", sender + ":" + now.getEpochSecond() / 3600, res, "spam").duplicate()) made++;
        }
        return made;
    }

    /** Personal accounts named like ExiWave staff or a bank helpline. */
    public int scanProfiles(Duration window) {
        if (!policies.get(Sip.Product.EXIWAVE, "fraud").enabled()) return 0;
        Instant now = clock.instant();
        List<Map<String, Object>> rows = jdbc.queryForList("""
                select u.id, u.display_name, u.updated_at from app_user u
                 where u.updated_at > ? and u.state <> 'DELETED' and u.account_type = 'PERSON' and u.display_name <> '' limit 5000""",
                Timestamp.from(now.minus(window)));
        int made = 0;
        for (Map<String, Object> r : rows) {
            DetectionRules.Result res = DetectionRules.impersonation((String) r.get("display_name"), false);
            if (!res.found()) continue;
            String subject = r.get("id") + ":" + Integer.toHexString(String.valueOf(r.get("display_name")).hashCode());
            if (!detections.record(Sip.Product.EXIWAVE, DetectionKind.IMPERSONATION, (UUID) r.get("id"), "profile-name", subject, res, "fraud").duplicate()) made++;
        }
        return made;
    }

    /** Accounts reported by many different people within a week → a FRAUD detection (and an incident for reviewers). */
    public int scanReports() {
        SipPolicies.Policy p = policies.get(Sip.Product.EXIWAVE, "fraud");
        if (!p.enabled()) return 0;
        int needed = Math.max(2, p.num("reportsForIncident"));
        Instant now = clock.instant();
        long week = now.getEpochSecond() / (7 * 86400);
        List<Map<String, Object>> rows = jdbc.queryForList("""
                select reported_user_id as uid, count(distinct reporter_id) as n from abuse_report
                 where reported_user_id is not null and created_at > ? group by reported_user_id having count(distinct reporter_id) >= ?""",
                Timestamp.from(now.minus(Duration.ofDays(7))), needed);
        int made = 0;
        for (Map<String, Object> r : rows) {
            int n = ((Number) r.get("n")).intValue();
            DetectionRules.Result res = DetectionRules.manyReports(n, needed);
            if (res.found() && !detections.record(Sip.Product.EXIWAVE, DetectionKind.FRAUD, (UUID) r.get("uid"), "reports-week", r.get("uid") + ":" + week, res, "fraud").duplicate()) made++;
        }
        return made;
    }

    /** Nightly: delete what the retention policy says is old enough. Returns rows deleted per table. */
    public Map<String, Integer> purge() {
        Instant now = clock.instant();
        Map<String, Integer> days = new java.util.HashMap<>();
        jdbc.query("select table_key, days from exi_data_retention_policy", rs -> { days.put(rs.getString(1), rs.getInt(2)); });
        Map<String, Integer> out = new java.util.LinkedHashMap<>();
        out.put("detection_events", del("delete from exi_detection_event where created_at < ? and (incident_id is null or incident_id in (select id from exi_security_incident where state in ('RESOLVED','DISMISSED')))", days, "detection_events", now));
        out.put("security_alerts", del("delete from exi_security_alert where created_at < ?", days, "security_alerts", now));
        out.put("fingerprints", del("delete from exi_message_fingerprint where last_seen_at < ?", days, "fingerprints", now));
        out.put("incidents", del("delete from exi_security_incident where coalesce(resolved_at, updated_at) < ? and state in ('RESOLVED','DISMISSED')", days, "incidents", now));
        out.put("forward_events", del("delete from forward_event where created_at < ?", days, "forward_events", now));
        out.put("login_events", del("delete from login_event where created_at < ?", days, "login_events", now));
        jdbc.update("delete from forward_origin o where not exists (select 1 from forward_event e where e.origin_id = o.id) and o.created_at < ?",
                Timestamp.from(now.minus(Duration.ofDays(days.getOrDefault("forward_events", 365)))));
        return out;
    }

    private int del(String sql, Map<String, Integer> days, String key, Instant now) {
        int d = Math.max(7, days.getOrDefault(key, 365));
        return jdbc.update(sql, Timestamp.from(now.minus(Duration.ofDays(d))));
    }
}
