package com.exiwave.it;

import com.exiwave.connect.domain.ConnectEnums.PlatformRole;
import com.exiwave.connect.domain.ConnectRepositories;
import com.exiwave.connect.domain.PlatformAdmin;
import com.exiwave.sip.ForwardIntelService;
import com.exiwave.sip.SipAccountData;
import com.exiwave.sip.SipJobs;
import com.exiwave.sip.TrustIds;
import com.exiwave.sip.UrlReputationService;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;

import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ThreadLocalRandom;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

/**
 * EXI-SIP end to end (4 Dec): Trust ID, sign-up by country, forwarding fingerprints and limits, link lists,
 * detections → incidents → alerts, report evidence with consent, sender risk, admin authorisation and audit,
 * and the end-to-end-encryption rule (no message text is ever stored).
 */
class SipIT extends AbstractIT {
    @Autowired JdbcTemplate jdbc;
    @Autowired ConnectRepositories.PlatformAdmins platformAdmins;
    @Autowired ForwardIntelService forwardIntel;
    @Autowired SipJobs jobs;
    @Autowired SipAccountData accountData;

    private Session admin(PlatformRole role) throws Exception {
        Session s = signUp();
        platformAdmins.save(new PlatformAdmin(s.userId(), role, null, Instant.now()));
        return s;
    }

    private static String uaePhone() { return "+97150" + String.format("%07d", ThreadLocalRandom.current().nextInt(10_000_000)); }

    private void requestOtp(String phone, int expect, String contains) throws Exception {
        String ip = "10.250." + ThreadLocalRandom.current().nextInt(1, 250) + "." + ThreadLocalRandom.current().nextInt(1, 250);
        String body = mvc.perform(post("/api/v1/auth/otp/request").with(r -> { r.setRemoteAddr(ip); return r; })
                .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(Map.of("phoneNumber", phone))))
                .andExpect(status(expect)).andReturn().getResponse().getContentAsString();
        if (contains != null) assertThat(body).contains(contains);
    }

    @Test
    void trustIdIsMadeAndExplainedWithoutPersonalData() throws Exception {
        Session a = signUp();
        JsonNode t = data(getAs("/api/v1/sip/me", a).andExpect(status(200)).andReturn());
        assertThat(TrustIds.valid(t.get("trustId").asText())).isTrue();
        assertThat(t.get("trustId").asText()).startsWith("EXI-IND-");
        assertThat(t.get("country").asText()).isEqualTo("IN");
        assertThat(t.get("classification").asText()).isEqualTo("VERIFIED");
        assertThat(t.get("reasons").toString()).contains("PHONE_VERIFIED").contains("NEW_ACCOUNT");
        assertThat(t.toString()).doesNotContain(a.phone().substring(3));
        // Same ID next time.
        assertThat(data(getAs("/api/v1/sip/me", a).andReturn()).get("trustId").asText()).isEqualTo(t.get("trustId").asText());
        getAs("/api/v1/sip/me", null).andExpect(status(401));
    }

    @Test
    void signUpByCountryIsSuperAdminOnlyAndRefusesBeforeAnSmsIsSent() throws Exception {
        String existingUae = uaePhone();
        Session uaeBefore = signIn(existingUae, null);   // exists before the rule
        Session platform = admin(PlatformRole.PLATFORM_ADMIN), sup = admin(PlatformRole.SUPER_ADMIN);
        Map<String, Object> block = Map.of("enabled", true, "settings", Map.of("mode", "BLOCK", "countries", List.of("AE"), "applyToExisting", false),
                "reason", "Pilot launch in India only");
        putJson("/api/v1/admin/sip/policies/signup_countries", platform, block).andExpect(status(403));
        putJson("/api/v1/admin/sip/policies/signup_countries", sup, Map.of("enabled", true, "settings", Map.of("mode", "BLOCK"), "reason", "x"))
                .andExpect(status(400));
        putJson("/api/v1/admin/sip/policies/signup_countries", sup, Map.of("enabled", true, "settings", Map.of("mode", "WHATEVER"), "reason", "Pilot launch in India only"))
                .andExpect(status(400));
        try {
            putJson("/api/v1/admin/sip/policies/signup_countries", sup, block).andExpect(status(200));
            requestOtp(uaePhone(), 403, "COUNTRY_NOT_AVAILABLE");
            assertThat(jdbc.queryForObject("select count(*) from audit_event where action = 'AUTH_COUNTRY_REFUSED' and target_id = 'AE'", Integer.class)).isGreaterThan(0);
            signUp();                                 // India still works
            signIn(existingUae, uaeBefore.deviceId()); // existing UAE account still signs in
            // Now existing accounts too.
            putJson("/api/v1/admin/sip/policies/signup_countries", sup, Map.of("enabled", true,
                    "settings", Map.of("mode", "BLOCK", "countries", List.of("AE"), "applyToExisting", true), "reason", "Pilot launch in India only")).andExpect(status(200));
            requestOtp(existingUae, 403, "COUNTRY_NOT_AVAILABLE");
            // ALLOW list: only India.
            putJson("/api/v1/admin/sip/policies/signup_countries", sup, Map.of("enabled", true,
                    "settings", Map.of("mode", "ALLOW", "countries", List.of("IN"), "applyToExisting", false), "reason", "Pilot launch in India only")).andExpect(status(200));
            requestOtp(uaePhone(), 403, "COUNTRY_NOT_AVAILABLE");
            signUp();
            assertThat(jdbc.queryForObject("select count(*) from audit_event where action = 'SIP_POLICY_SAVED' and target_id = 'signup_countries' and actor_user_id = ?",
                    Integer.class, sup.userId())).isEqualTo(3);
        } finally {
            deleteAs("/api/v1/admin/sip/policies/signup_countries?reason=Test%20finished%2C%20back%20to%20default", sup).andExpect(status(200));
        }
        requestOtp(uaePhone(), 200, null);
    }

    @Test
    void forwardedMessagesAreCountedByFingerprintAndRecipientsAreWarned() throws Exception {
        Session origin = signUp();
        JsonNode key = data(getAs("/api/v1/sip/fingerprint-key", origin).andExpect(status(200)).andReturn());
        String epoch = key.get("epoch").asText();
        assertThat(key.get("enabled").asBoolean()).isTrue();
        assertThat(key.get("key").asText()).hasSizeGreaterThan(20);
        String secretText = "Free iPhone giveaway " + UUID.randomUUID();
        String fp = forwardIntel.fingerprint(epoch, secretText.toLowerCase());
        String originId = null;
        for (int i = 0; i < 4; i++) {
            Session fwd = signUp(), to = signUp();
            Map<String, Object> req = new HashMap<>(Map.of("clientMessageId", "fw-" + UUID.randomUUID(), "toUserId", to.userId().toString(), "hops", 1 + i,
                    "fingerprint", fp, "epoch", epoch, "text", secretText));   // a modified app sending text: ignored, never stored
            if (originId == null) { req.put("originUserId", origin.userId().toString()); req.put("sourceMessageId", "m-" + UUID.randomUUID()); }
            else req.put("originId", originId);
            JsonNode r = data(postJson("/api/v1/forwards", fwd, req).andExpect(status(200)).andReturn());
            originId = r.get("originId").asText();
            assertThat(r.get("risk").asText()).isEqualTo("LOW");
        }
        JsonNode look = data(postJson("/api/v1/sip/fingerprints/lookup", signUp(), Map.of("epoch", epoch, "fingerprint", fp)).andExpect(status(200)).andReturn());
        assertThat(look.get("circulation").asInt()).isEqualTo(4);
        assertThat(jdbc.queryForObject("select distinct_forwarders from exi_message_fingerprint where fp = ?", Integer.class, fp)).isEqualTo(4);
        assertThat(jdbc.queryForObject("select count(*) from forward_event where fingerprint_id is not null and origin_id = ?::uuid", Integer.class, originId)).isEqualTo(4);
        // Unknown fingerprint: nothing known, nothing created.
        JsonNode none = data(postJson("/api/v1/sip/fingerprints/lookup", origin, Map.of("epoch", epoch, "fingerprint", "A".repeat(43))).andExpect(status(200)).andReturn());
        assertThat(none.get("circulation").asInt()).isZero();
        postJson("/api/v1/sip/fingerprints/lookup", origin, Map.of("epoch", epoch, "fingerprint", "not a hash!")).andExpect(status(400));
        // Old key months are refused.
        Session x = signUp();
        postJson("/api/v1/forwards", x, Map.of("clientMessageId", "old-" + UUID.randomUUID(), "toUserId", signUp().userId().toString(), "originId", originId, "hops", 2,
                "fingerprint", fp, "epoch", "2020-01")).andExpect(status(400));
        // End-to-end encryption: the text exists nowhere in the database.
        for (String table : List.of("forward_event", "forward_origin", "exi_message_fingerprint", "exi_detection_event", "audit_event")) {
            Integer n = jdbc.queryForObject("select count(*) from " + table + " t where t::text like ?", Integer.class, "%" + secretText + "%");
            assertThat(n).as(table).isZero();
        }
    }

    @Test
    void forwardLimitsAndReviewerRestriction() throws Exception {
        Session a = signUp(), origin = signUp();
        String originId = null;
        for (int i = 0; i < 5; i++) {
            Map<String, Object> req = new HashMap<>(Map.of("clientMessageId", "lim-" + UUID.randomUUID(), "toUserId", signUp().userId().toString(), "hops", 1));
            if (originId == null) { req.put("originUserId", origin.userId().toString()); req.put("sourceMessageId", "lim-src"); } else req.put("originId", originId);
            originId = data(postJson("/api/v1/forwards", a, req).andExpect(status(200)).andReturn()).get("originId").asText();
        }
        // 6th chat for the same message within minutes → refused, and the refused forward isn't kept.
        postJson("/api/v1/forwards", a, Map.of("clientMessageId", "lim-6", "toUserId", signUp().userId().toString(), "originId", originId, "hops", 1))
                .andExpect(status(429));
        assertThat(jdbc.queryForObject("select count(*) from forward_event where forwarder_user_id = ?", Integer.class, a.userId())).isEqualTo(5);

        // A super admin restricts an account: it can't forward any more. A platform admin can't restrict.
        Session b = signUp(), platform = admin(PlatformRole.PLATFORM_ADMIN), sup = admin(PlatformRole.SUPER_ADMIN);
        Map<String, Object> restrict = Map.of("classification", "RESTRICTED", "reason", "Confirmed scam campaign T-88");
        putJson("/api/v1/admin/sip/trust/" + b.userId() + "/classification", platform, restrict).andExpect(status(403));
        putJson("/api/v1/admin/sip/trust/" + sup.userId() + "/classification", sup, restrict).andExpect(status(400)); // not yourself
        JsonNode t = data(putJson("/api/v1/admin/sip/trust/" + b.userId() + "/classification", sup, restrict).andExpect(status(200)).andReturn());
        assertThat(t.get("classification").asText()).isEqualTo("RESTRICTED");
        postJson("/api/v1/forwards", b, Map.of("clientMessageId", "r-1", "toUserId", a.userId().toString(), "originUserId", origin.userId().toString(),
                "sourceMessageId", "r-src", "hops", 1)).andExpect(status(403));
        // The rules don't override a reviewer; AUTO hands it back.
        getAs("/api/v1/sip/me", b).andExpect(status(200));
        assertThat(jdbc.queryForObject("select classification from exi_trust_identity where user_id = ?", String.class, b.userId())).isEqualTo("RESTRICTED");
        putJson("/api/v1/admin/sip/trust/" + b.userId() + "/classification", sup, Map.of("classification", "AUTO", "reason", "Appeal accepted, case T-88"))
                .andExpect(status(200));
        assertThat(jdbc.queryForObject("select classification from exi_trust_identity where user_id = ?", String.class, b.userId())).isEqualTo("VERIFIED");
        assertThat(jdbc.queryForObject("select count(*) from audit_event where action = 'SIP_TRUST_CLASSIFIED' and target_id = ?", Integer.class, b.userId().toString())).isEqualTo(2);
        // Look-ups by Trust ID need a reason and are audited.
        String trustId = jdbc.queryForObject("select trust_id from exi_trust_identity where user_id = ?", String.class, b.userId());
        getAs("/api/v1/admin/sip/trust?q=" + trustId + "&reason=x", platform).andExpect(status(400));
        getAs("/api/v1/admin/sip/trust?q=" + trustId + "&reason=Checking%20report%20R-12", a).andExpect(status(403));
        JsonNode l = data(getAs("/api/v1/admin/sip/trust?q=" + trustId + "&reason=Checking%20report%20R-12", platform).andExpect(status(200)).andReturn());
        assertThat(l.get("userId").asText()).isEqualTo(b.userId().toString());
    }

    @Test
    void linkListsUseHashPrefixesOnly() throws Exception {
        Session user = signUp(), platform = admin(PlatformRole.PLATFORM_ADMIN);
        String host = "evil-phish-" + UUID.randomUUID().toString().substring(0, 8) + ".example";
        postJson("/api/v1/admin/sip/urls", user, Map.of("address", host, "kind", "HOST", "verdict", "MALICIOUS")).andExpect(status(403));
        postJson("/api/v1/admin/sip/urls", platform, Map.of("address", "not a link", "kind", "HOST")).andExpect(status(400));
        JsonNode e = data(postJson("/api/v1/admin/sip/urls", platform, Map.of("address", "https://www." + host + "/login", "kind", "HOST", "verdict", "MALICIOUS",
                "category", "PHISHING")).andExpect(status(200)).andReturn());
        String hash = UrlReputationService.sha256(host);
        assertThat(e.get("prefix").asText()).isEqualTo(hash.substring(0, 8));
        JsonNode p = data(getAs("/api/v1/sip/url-prefixes", user).andExpect(status(200)).andReturn());
        assertThat(p.get("prefixes").toString()).contains(hash.substring(0, 8));
        JsonNode v = data(postJson("/api/v1/sip/url-check", user, Map.of("hashes", List.of(hash, UrlReputationService.sha256("example.org")))).andExpect(status(200)).andReturn());
        assertThat(v.size()).isEqualTo(1);
        assertThat(v.get(0).get("verdict").asText()).isEqualTo("MALICIOUS");
        postJson("/api/v1/sip/url-check", user, Map.of("hashes", List.of("https://" + host))).andExpect(status(400));
        deleteAs("/api/v1/admin/sip/urls/" + e.get("id").asText(), platform).andExpect(status(200));
        assertThat(data(getAs("/api/v1/sip/url-prefixes", user).andReturn()).get("prefixes").toString()).doesNotContain(hash.substring(0, 8));
    }

    @Test
    void impossibleTravelOpensAnIncidentAndTellsTheOwnerOnce() throws Exception {
        Session a = signUp(), other = signUp();
        Instant now = Instant.now();
        jdbc.update("insert into login_event (id, user_id, device_id, method, country, created_at) values (?,?,?,?,?,?)",
                UUID.randomUUID(), a.userId(), UUID.randomUUID(), "OTP", "IN", Timestamp.from(now.minus(Duration.ofHours(2))));
        UUID suspicious = UUID.randomUUID();
        jdbc.update("insert into login_event (id, user_id, device_id, method, country, created_at) values (?,?,?,?,?,?)",
                suspicious, a.userId(), UUID.randomUUID(), "OTP", "US", Timestamp.from(now.minus(Duration.ofMinutes(1))));
        // A person who turned alerts off isn't told (the incident still opens).
        Session quiet = signUp();
        putJson("/api/v1/sip/consents", quiet, Map.of("purpose", "SECURITY_ALERTS", "granted", false)).andExpect(status(200));
        jdbc.update("insert into login_event (id, user_id, device_id, method, country, created_at) values (?,?,?,?,?,?)",
                UUID.randomUUID(), quiet.userId(), UUID.randomUUID(), "OTP", "IN", Timestamp.from(now.minus(Duration.ofHours(1))));
        jdbc.update("insert into login_event (id, user_id, device_id, method, country, created_at) values (?,?,?,?,?,?)",
                UUID.randomUUID(), quiet.userId(), UUID.randomUUID(), "OTP", "GB", Timestamp.from(now.minus(Duration.ofMinutes(2))));
        jobs.scanLogins(Duration.ofMinutes(10));
        assertThat(jdbc.queryForObject("select count(*) from exi_detection_event where user_id = ?", Integer.class, quiet.userId())).isEqualTo(1);
        assertThat(jdbc.queryForObject("select count(*) from exi_security_alert where user_id = ?", Integer.class, quiet.userId())).isZero();
        assertThat(jobs.scanLogins(Duration.ofMinutes(10))).as("idempotent").isZero();
        assertThat(jdbc.queryForObject("select count(*) from exi_detection_event where subject_id = ?", Integer.class, suspicious.toString())).isEqualTo(1);
        String risk = jdbc.queryForObject("select risk_level from exi_detection_event where subject_id = ?", String.class, suspicious.toString());
        assertThat(risk).isEqualTo("HIGH");
        UUID incident = jdbc.queryForObject("select incident_id from exi_detection_event where subject_id = ?", UUID.class, suspicious.toString());
        assertThat(incident).isNotNull();
        // The owner hears about it; nobody else sees it, nor can mark it.
        JsonNode alerts = data(getAs("/api/v1/sip/alerts", a).andExpect(status(200)).andReturn());
        assertThat(alerts.toString()).contains("SIP_LOGIN_ANOMALY").contains("If this wasn't you");
        assertThat(data(getAs("/api/v1/sip/alerts", other).andReturn()).toString()).doesNotContain(alerts.get(0).get("id").asText());
        assertThat(data(postJson("/api/v1/sip/alerts/" + alerts.get(0).get("id").asText() + "/seen", other).andReturn()).get("seen").asBoolean()).isFalse();
        assertThat(data(postJson("/api/v1/sip/alerts/" + alerts.get(0).get("id").asText() + "/seen", a).andReturn()).get("seen").asBoolean()).isTrue();

        // Reviewers: dashboard, incident detail, update with reason and version.
        Session platform = admin(PlatformRole.PLATFORM_ADMIN);
        getAs("/api/v1/admin/sip/dashboard", a).andExpect(status(403));
        JsonNode dash = data(getAs("/api/v1/admin/sip/dashboard?days=1&risk=HIGH", platform).andExpect(status(200)).andReturn());
        assertThat(dash.get("totals").get("detections").asLong()).isGreaterThanOrEqualTo(1);
        assertThat(dash.get("byKind").toString()).contains("LOGIN_ANOMALY");
        getAs("/api/v1/admin/sip/dashboard?country=IND", platform).andExpect(status(400));
        JsonNode det = data(getAs("/api/v1/admin/sip/incidents/" + incident, platform).andExpect(status(200)).andReturn());
        assertThat(det.get("detections").size()).isEqualTo(1);
        long version = det.get("incident").get("version").asLong();
        patchJson("/api/v1/admin/sip/incidents/" + incident, platform, Map.of("state", "RESOLVED", "reason", "short")).andExpect(status(400));
        patchJson("/api/v1/admin/sip/incidents/" + incident, platform, Map.of("state", "RESOLVED", "reason", "Owner confirmed travel", "version", version + 5))
                .andExpect(status(409));
        JsonNode done = data(patchJson("/api/v1/admin/sip/incidents/" + incident, platform, Map.of("state", "RESOLVED", "assignToMe", true,
                "reason", "Owner confirmed the trip to the US", "version", version)).andExpect(status(200)).andReturn());
        assertThat(done.get("incident").get("state").asText()).isEqualTo("RESOLVED");
        assertThat(done.get("incident").get("assigneeId").asText()).isEqualTo(platform.userId().toString());
        assertThat(jdbc.queryForObject("select count(*) from audit_event where action = 'SIP_INCIDENT_UPDATED' and target_id = ?", Integer.class, incident.toString())).isEqualTo(1);
    }

    @Test
    void spamScanFindsNewAccountsMessagingStrangers() throws Exception {
        Session spammer = signUp(), normal = signUp();
        Instant now = Instant.now();
        for (int i = 0; i < 31; i++) {
            jdbc.update("""
                    insert into message_envelope (id, sender_id, sender_device_id, client_message_id, conversation_type, recipient_user_id, content_type, ciphertext, sequence, created_at, expires_at)
                    values (?,?,?,?, 'DIRECT', ?, 'text', ?, ?, ?, ?)""", UUID.randomUUID(), spammer.userId(), spammer.deviceId(), "spam-" + UUID.randomUUID(),
                    UUID.randomUUID(), new byte[]{1, 2, 3}, 100_000 + i, Timestamp.from(now.minusSeconds(60)), Timestamp.from(now.plus(Duration.ofDays(7))));
        }
        for (int i = 0; i < 5; i++) {
            jdbc.update("""
                    insert into message_envelope (id, sender_id, sender_device_id, client_message_id, conversation_type, recipient_user_id, content_type, ciphertext, sequence, created_at, expires_at)
                    values (?,?,?,?, 'DIRECT', ?, 'text', ?, ?, ?, ?)""", UUID.randomUUID(), normal.userId(), normal.deviceId(), "ok-" + UUID.randomUUID(),
                    UUID.randomUUID(), new byte[]{1}, 100_000 + i, Timestamp.from(now.minusSeconds(60)), Timestamp.from(now.plus(Duration.ofDays(7))));
        }
        jobs.scanSpam();
        assertThat(jdbc.queryForObject("select count(*) from exi_detection_event where kind = 'SPAM' and user_id = ?", Integer.class, spammer.userId())).isEqualTo(1);
        assertThat(jdbc.queryForObject("select count(*) from exi_detection_event where kind = 'SPAM' and user_id = ?", Integer.class, normal.userId())).isZero();
        // The suspected spammer is NOT alerted (that would teach them the threshold).
        assertThat(jdbc.queryForObject("select count(*) from exi_security_alert where user_id = ?", Integer.class, spammer.userId())).isZero();
        // A recipient asking about this stranger is warned; repeated detections push the trust classification.
        Session recipient = signUp();
        JsonNode r = data(getAs("/api/v1/sip/sender-risk/" + spammer.userId(), recipient).andExpect(status(200)).andReturn());
        assertThat(r.get("level").asText()).isEqualTo("MEDIUM");
        assertThat(r.get("reasons").toString()).contains("NOT_IN_CONTACTS").contains("NEW_ACCOUNT");
        getAs("/api/v1/sip/sender-risk/" + recipient.userId(), recipient).andExpect(status(400));
    }

    @Test
    void reportEvidenceNeedsConsentIsEncryptedAndOpeningItIsAudited() throws Exception {
        Session reporter = signUp(), bad = signUp(), stranger = signUp(), platform = admin(PlatformRole.PLATFORM_ADMIN);
        String reportId = data(postJson("/api/v1/reports", reporter, Map.of("reportedUserId", bad.userId().toString(), "category", "SPAM", "note", "scam"))
                .andExpect(status(200)).andReturn()).get("id").asText();
        String text = "Send OTP to claim prize " + UUID.randomUUID();
        postJson("/api/v1/sip/reports/" + reportId + "/evidence", reporter, Map.of("text", text, "consent", false)).andExpect(status(400));
        postJson("/api/v1/sip/reports/" + reportId + "/evidence", stranger, Map.of("text", text, "consent", true)).andExpect(status(404));
        JsonNode ok = data(postJson("/api/v1/sip/reports/" + reportId + "/evidence", reporter, Map.of("text", text, "consent", true)).andExpect(status(200)).andReturn());
        assertThat(ok.get("evidenceStored").asBoolean()).isTrue();
        String stored = jdbc.queryForObject("select evidence_cipher from abuse_report where id = ?::uuid", String.class, reportId);
        assertThat(stored).isNotBlank().doesNotContain("Send OTP");
        assertThat(data(getAs("/api/v1/sip/consents", reporter).andReturn()).get("REPORT_CONTENT_REVIEW").asBoolean()).isTrue();
        // Queue shows that evidence exists, not the text.
        JsonNode q = data(getAs("/api/v1/admin/sip/reports?state=OPEN&limit=500", platform).andExpect(status(200)).andReturn());
        assertThat(q.toString()).contains(reportId).doesNotContain("Send OTP");
        getAs("/api/v1/admin/sip/reports/" + reportId + "/evidence?reason=x", platform).andExpect(status(400));
        getAs("/api/v1/admin/sip/reports/" + reportId + "/evidence?reason=Reviewing%20spam%20report", reporter).andExpect(status(403));
        JsonNode ev = data(getAs("/api/v1/admin/sip/reports/" + reportId + "/evidence?reason=Reviewing%20spam%20report", platform).andExpect(status(200)).andReturn());
        assertThat(ev.get("text").asText()).isEqualTo(text);
        assertThat(jdbc.queryForObject("select count(*) from audit_event where action = 'SIP_EVIDENCE_VIEWED' and target_id = ?", Integer.class, reportId)).isEqualTo(1);
        // Several people reporting one account → FRAUD detection + incident, once per week.
        for (int i = 0; i < 2; i++) postJson("/api/v1/reports", signUp(), Map.of("reportedUserId", bad.userId().toString(), "category", "SPAM")).andExpect(status(200));
        jobs.scanReports();
        assertThat(jobs.scanReports()).isZero();
        assertThat(jdbc.queryForObject("select count(*) from exi_detection_event where kind = 'FRAUD' and user_id = ?", Integer.class, bad.userId())).isEqualTo(1);
        assertThat(jdbc.queryForObject("select count(*) from exi_security_incident where kind = 'FRAUD' and user_id = ?", Integer.class, bad.userId())).isEqualTo(1);
        assertThat(jdbc.queryForObject("select count(*) from exi_security_alert where user_id = ?", Integer.class, bad.userId())).as("the reported person isn't tipped off").isZero();
        JsonNode d = data(postJson("/api/v1/admin/sip/reports/" + reportId + "/decision", platform, Map.of("state", "ACTIONED", "reason", "Scam confirmed; account restricted"))
                .andExpect(status(200)).andReturn());
        assertThat(d.get("state").asText()).isEqualTo("ACTIONED");
        // Consent can be withdrawn.
        assertThat(data(putJson("/api/v1/sip/consents", reporter, Map.of("purpose", "REPORT_CONTENT_REVIEW", "granted", false)).andReturn())
                .get("REPORT_CONTENT_REVIEW").asBoolean()).isFalse();
        putJson("/api/v1/sip/consents", reporter, Map.of("purpose", "SELL_MY_DATA", "granted", true)).andExpect(status(400));
        // Withdrawing deletes shared messages from reports not yet reviewed.
        String second = data(postJson("/api/v1/reports", reporter, Map.of("reportedUserId", bad.userId().toString(), "category", "SPAM"))
                .andExpect(status(200)).andReturn()).get("id").asText();
        putJson("/api/v1/sip/consents", reporter, Map.of("purpose", "REPORT_CONTENT_REVIEW", "granted", true)).andExpect(status(200));
        postJson("/api/v1/sip/reports/" + second + "/evidence", reporter, Map.of("text", text, "consent", true)).andExpect(status(200));
        putJson("/api/v1/sip/consents", reporter, Map.of("purpose", "REPORT_CONTENT_REVIEW", "granted", false)).andExpect(status(200));
        assertThat(jdbc.queryForObject("select evidence_cipher from abuse_report where id = ?::uuid", String.class, second)).isNull();
        assertThat(jdbc.queryForObject("select evidence_cipher from abuse_report where id = ?::uuid", String.class, reportId)).as("already reviewed").isNotNull();
    }

    @Test
    void policiesRetentionAndAuditAreAdminOnly() throws Exception {
        Session user = signUp(), platform = admin(PlatformRole.PLATFORM_ADMIN), sup = admin(PlatformRole.SUPER_ADMIN);
        getAs("/api/v1/admin/sip/policies", user).andExpect(status(403));
        JsonNode pol = data(getAs("/api/v1/admin/sip/policies", platform).andExpect(status(200)).andReturn());
        // 4 Dec (pm): +3 phone-side switches (qr, unknown_sender, unsafe_files) — see SipMobile1204IT.
        assertThat(pol.size()).isEqualTo(16);
        assertThat(pol.toString()).contains("signup_countries").contains("login_anomaly").contains("sensitive_info")
                .contains("\"qr\"").contains("unknown_sender").contains("unsafe_files");
        putJson("/api/v1/admin/sip/retention", platform, Map.of("days", Map.of("fingerprints", 60), "reason", "Shorter keep for fingerprints")).andExpect(status(403));
        putJson("/api/v1/admin/sip/retention", sup, Map.of("days", Map.of("fingerprints", 2), "reason", "Shorter keep for fingerprints")).andExpect(status(400));
        putJson("/api/v1/admin/sip/retention", sup, Map.of("days", Map.of("passwords", 60), "reason", "Shorter keep for fingerprints")).andExpect(status(400));
        JsonNode r = data(putJson("/api/v1/admin/sip/retention", sup, Map.of("days", Map.of("fingerprints", 60), "reason", "Shorter keep for fingerprints"))
                .andExpect(status(200)).andReturn());
        assertThat(r.toString()).contains("\"days\":60");
        putJson("/api/v1/admin/sip/retention", sup, Map.of("days", Map.of("fingerprints", 90), "reason", "Back to the default of 90")).andExpect(status(200));
        getAs("/api/v1/admin/sip/audit", platform).andExpect(status(403));
        assertThat(data(getAs("/api/v1/admin/sip/audit", sup).andExpect(status(200)).andReturn()).toString()).contains("SIP_RETENTION_SAVED");
        // Client policy is available to every signed-in app.
        JsonNode cp = data(getAs("/api/v1/sip/client-policy", user).andExpect(status(200)).andReturn());
        assertThat(cp.get("maxChatsPerForward").asInt()).isEqualTo(5);
        assertThat(cp.get("sensitiveInfoWarning").asBoolean()).isTrue();
    }

    @Test
    void deletingTheAccountRemovesSecurityRecords() throws Exception {
        Session a = signUp();
        getAs("/api/v1/sip/me", a).andExpect(status(200));
        assertThat(jdbc.queryForObject("select count(*) from exi_trust_identity where user_id = ?", Integer.class, a.userId())).isEqualTo(1);
        @SuppressWarnings("unchecked") Map<String, Object> export = (Map<String, Object>) accountData.exportUserData(a.userId());
        assertThat(export.get("trustIdentity").toString()).contains("EXI-IND-");
        accountData.eraseUserData(a.userId());
        assertThat(jdbc.queryForObject("select count(*) from exi_trust_identity where user_id = ?", Integer.class, a.userId())).isZero();
    }
}
