package com.exiwave.sip;

import com.exiwave.common.error.ApiException;
import com.exiwave.common.ratelimit.RateLimiter;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/** What the apps ask: the settings they enforce on the phone, and "is this unknown sender risky?". */
@Service
public class SipUserService {
    private final JdbcTemplate jdbc;
    private final SipPolicies policies;
    private final RateLimiter rateLimiter;
    private final Clock clock;

    public SipUserService(JdbcTemplate jdbc, SipPolicies policies, RateLimiter rateLimiter, Clock clock) {
        this.jdbc = jdbc;
        this.policies = policies;
        this.rateLimiter = rateLimiter;
        this.clock = clock;
    }

    /** The phone-side switches. Only what the app needs; never thresholds that would help someone stay just under them. */
    public Map<String, Object> clientPolicy() {
        Sip.Product p = Sip.Product.EXIWAVE;
        SipPolicies.Policy fw = policies.get(p, "forwarding"), urls = policies.get(p, "urls"), fps = policies.get(p, "fingerprints"),
                sens = policies.get(p, "sensitive_info"), att = policies.get(p, "attachments"), fraud = policies.get(p, "fraud");
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("maxChatsPerForward", fw.enabled() ? Math.max(1, fw.num("maxChatsPerForward")) : 0);
        out.put("fingerprints", fps.enabled());
        out.put("urlCheck", urls.enabled());
        out.put("urlWarnSuspicious", urls.enabled() && urls.flag("warnSuspicious"));
        out.put("urlBlockMalicious", urls.enforcing() && urls.flag("blockMalicious"));
        out.put("sensitiveInfoWarning", sens.enabled() && sens.flag("warnBeforeSend"));
        out.put("blockExecutables", att.enabled() && att.flag("blockExecutables"));
        out.put("scamPhraseWarning", fraud.enabled());
        out.put("qrCheck", policies.get(p, "qr").enabled());
        out.put("unknownSenderWarning", policies.get(p, "unknown_sender").enabled());
        out.put("unsafeFileWarning", policies.get(p, "unsafe_files").enabled());
        return out;
    }

    public record SenderRisk(String level, List<Sip.Reason> reasons, boolean inContacts, long accountAgeDays, boolean verifiedBusiness) {}

    /**
     * Shown above a chat from someone who isn't in your contacts. Says only what helps you decide (new account,
     * under review, reported by many), never who reported or why a reviewer acted.
     */
    @Transactional(readOnly = true)
    public SenderRisk senderRisk(UUID me, UUID other) {
        rateLimiter.check("sip:sender:" + me, 300, Duration.ofMinutes(10));
        if (me.equals(other)) throw ApiException.badRequest("That's you.");
        Map<String, Object> u = jdbc.query("select created_at, coalesce(account_type, 'PERSON'), state from app_user where id = ?",
                rs -> rs.next() ? Map.<String, Object>of("created", rs.getTimestamp(1), "type", rs.getString(2), "state", rs.getString(3)) : null, other);
        if (u == null || "DELETED".equals(u.get("state"))) throw ApiException.notFound("User");
        boolean contact = n("select count(*) from contact where owner_id = ? and contact_user_id = ?", me, other) > 0;
        long age = Duration.between(((Timestamp) u.get("created")).toInstant(), clock.instant()).toDays();
        boolean business = "BUSINESS".equals(u.get("type")) && n("select count(*) from business_account where user_id = ? and verified and status = 'ACTIVE'", other) > 0;
        String cls = jdbc.query("select classification from exi_trust_identity where user_id = ?", rs -> rs.next() ? rs.getString(1) : null, other);
        long reports = n("select count(distinct reporter_id) from abuse_report where reported_user_id = ? and created_at > ?", other, Timestamp.from(clock.instant().minus(Duration.ofDays(30))));
        return assess(contact, age, business, cls, reports);
    }

    /** Pure, tested separately. */
    static SenderRisk assess(boolean contact, long ageDays, boolean verifiedBusiness, String classification, long reporters30d) {
        List<Sip.Reason> r = new ArrayList<>();
        Sip.Risk risk = Sip.Risk.LOW;
        if (!contact) r.add(new Sip.Reason("NOT_IN_CONTACTS", "Not in your contacts."));
        if (ageDays < 7) { r.add(new Sip.Reason("NEW_ACCOUNT", "Joined ExiWave " + (ageDays == 0 ? "today" : ageDays + (ageDays == 1 ? " day ago" : " days ago")) + ".")); if (!contact) risk = Sip.Risk.MEDIUM; }
        if ("SUSPICIOUS".equals(classification) || "RESTRICTED".equals(classification)) { risk = Sip.Risk.HIGH; r.add(new Sip.Reason("UNDER_REVIEW", "This account is under security review.")); }
        if (reporters30d >= 3) { risk = Sip.Risk.max(risk, Sip.Risk.HIGH); r.add(new Sip.Reason("REPORTED", "Reported by several people recently.")); }
        if (verifiedBusiness && risk == Sip.Risk.LOW) r.add(new Sip.Reason("VERIFIED_BUSINESS", "A verified business."));
        return new SenderRisk(risk.name(), r, contact, ageDays, verifiedBusiness);
    }

    private long n(String sql, Object... a) { Long v = jdbc.queryForObject(sql, Long.class, a); return v == null ? 0 : v; }
}
