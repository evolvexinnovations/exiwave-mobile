package com.exiwave.sip;

import com.exiwave.common.lifecycle.AccountDataEraser;
import com.exiwave.common.lifecycle.AccountDataExporter;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

/** Account deletion removes the person's security records; the export shows them everything held about them. */
@Component
public class SipAccountData implements AccountDataEraser, AccountDataExporter {
    private final JdbcTemplate jdbc;

    public SipAccountData(JdbcTemplate jdbc) { this.jdbc = jdbc; }

    @Override public String domain() { return "security"; }

    @Override
    public void eraseUserData(UUID userId) {
        jdbc.update("delete from exi_security_alert where user_id = ?", userId);
        jdbc.update("delete from exi_user_consent where user_id = ?", userId);
        jdbc.update("delete from exi_device_trust where user_id = ?", userId);
        jdbc.update("delete from exi_identity_verification where user_id = ?", userId);
        jdbc.update("delete from exi_sender_reputation where user_id = ?", userId);
        jdbc.update("delete from exi_fingerprint_forwarder where user_id = ?", userId);
        jdbc.update("delete from exi_trust_identity where user_id = ?", userId);
        // Detections and incidents stay as anonymous counts (rule codes only), no longer linked to the person.
        jdbc.update("update exi_detection_event set user_id = null, country = null where user_id = ?", userId);
        jdbc.update("update exi_security_incident set user_id = null where user_id = ?", userId);
    }

    @Override
    public Object exportUserData(UUID userId) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("trustIdentity", jdbc.queryForList("select trust_id as \"trustId\", country, classification, reasons, security_status as \"securityStatus\", created_at as \"createdAt\", updated_at as \"updatedAt\" from exi_trust_identity where user_id = ?", userId));
        out.put("verifications", jdbc.queryForList("select method, status, verified_at as \"verifiedAt\" from exi_identity_verification where user_id = ?", userId));
        out.put("deviceTrust", jdbc.queryForList("select device_id as \"deviceId\", score, level, reasons, updated_at as \"updatedAt\" from exi_device_trust where user_id = ?", userId));
        out.put("alerts", jdbc.queryForList("select level, code, message, created_at as \"createdAt\", seen_at as \"seenAt\" from exi_security_alert where user_id = ? order by created_at desc", userId));
        out.put("consents", jdbc.queryForList("select purpose, granted, created_at as \"createdAt\" from exi_user_consent where user_id = ? order by created_at desc", userId));
        out.put("detections", jdbc.queryForList("select kind, risk_level as risk, explanation, created_at as \"createdAt\" from exi_detection_event where user_id = ? order by created_at desc limit 500", userId));
        return out;
    }
}
