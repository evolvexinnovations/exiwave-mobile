package com.exiwave.it;

import com.exiwave.connect.domain.ConnectEnums.PlatformRole;
import com.exiwave.connect.domain.ConnectRepositories;
import com.exiwave.connect.domain.PlatformAdmin;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.TestPropertySource;

import java.time.Duration;
import java.time.Instant;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;

/** 23 Dec (workflow audit F8): a free trial for an organization's first workflow — off until a super admin sets the days. */
@TestPropertySource(properties = {"exiwave.connect.trust.enforce=true", "exiwave.connect.engine.enabled=false"})
class FreeTrialIT extends AbstractIT {
    @Autowired ConnectRepositories.PlatformAdmins platformAdmins;
    @Autowired JdbcTemplate jdbc;

    JsonNode ok(org.springframework.test.web.servlet.ResultActions r) throws Exception {
        var res = r.andReturn();
        assertThat(res.getResponse().getStatus()).as(res.getResponse().getContentAsString()).isEqualTo(200);
        return data(res);
    }
    int code(org.springframework.test.web.servlet.ResultActions r) throws Exception { return r.andReturn().getResponse().getStatus(); }

    @Test
    void trialIsOffByDefault_oneTrialPerOrganization_auditedSetting() throws Exception {
        Session platform = signUp(), admin = signUp();
        platformAdmins.save(new PlatformAdmin(platform.userId(), PlatformRole.SUPER_ADMIN, null, Instant.now()));
        String orgId = ok(postJson("/api/v1/admin/organizations", platform, Map.of("name", "Trial Co " + UUID.randomUUID().toString().substring(0, 5), "category", "BUSINESS", "adminPhoneNumber", admin.phone()))).get("id").asText();
        ok(postJson("/api/v1/connect/invitations/" + ok(getAs("/api/v1/connect/invitations", admin)).get(0).get("id").asText() + "/accept", admin));
        String o = "/api/v1/connect/orgs/" + orgId;
        String biz = ok(postJson(o + "/business-accounts", admin, Map.of("handle", "tr" + UUID.randomUUID().toString().substring(0, 6), "displayName", "Trial Biz " + UUID.randomUUID().toString().substring(0, 4)))).get("id").asText();
        // the business is verified and its tick subscription is paid (what the trial needs first)
        jdbc.update("update business_account set tick_status = 'VERIFIED', tick_expires_at = now() + interval '300 days', plan_expires_at = now() + interval '30 days' where id = ?::uuid", biz);
        Map<String, Object> greet = new LinkedHashMap<>(Map.of("id", "g", "type", "TRIGGER_GREETING", "label", "g", "position", Map.of("x", 0, "y", 0), "config", Map.of("businessAccountId", biz)));
        Map<String, Object> say = new LinkedHashMap<>(Map.of("id", "s", "type", "SEND_TEXT", "label", "s", "position", Map.of("x", 0, "y", 0), "config", Map.of("text", "Hello")));
        Map<String, Object> def = Map.of("nodes", List.of(greet, say), "edges", List.of(Map.of("id", "e", "source", "g", "target", "s", "sourceHandle", "out")));
        String wf1 = ok(postJson(o + "/workflows", admin, Map.of("name", "First", "definition", def))).get("workflow").get("id").asText();
        String wf2 = ok(postJson(o + "/workflows", admin, Map.of("name", "Second", "definition", def))).get("workflow").get("id").asText();

        // off by default (0 days)
        jdbc.update("update connect_setting set value = '0' where key = 'workflow_trial_days'");
        assertThat(ok(getAs(o + "/workflows/" + wf1 + "/plan", admin)).get("trialDays").asInt()).isZero();
        assertThat(code(postJson(o + "/workflows/" + wf1 + "/plan/trial", admin, Map.of()))).isEqualTo(409);
        // only a super admin can turn it on; it's audited
        assertThat(code(putJson("/api/v1/admin/connect-settings/workflow-trial-days", admin, Map.of("days", 7, "reason", "x")))).isEqualTo(403);
        assertThat(ok(putJson("/api/v1/admin/connect-settings/workflow-trial-days", platform, Map.of("days", 7, "reason", "launch offer"))).get("workflowTrialDays").asInt()).isEqualTo(7);
        assertThat(jdbc.queryForObject("select count(*) from audit_event where action = 'CONNECT_TRIAL_DAYS_SET'", Integer.class)).isPositive();

        assertThat(ok(getAs(o + "/workflows/" + wf1 + "/plan", admin)).get("trialDays").asInt()).isEqualTo(7);
        JsonNode started = ok(postJson(o + "/workflows/" + wf1 + "/plan/trial", admin, Map.of()));
        assertThat(started.get("live").asBoolean()).isTrue();
        Instant until = Instant.parse(started.get("expiresAt").asText());
        assertThat(Duration.between(Instant.now(), until).toDays()).isBetween(6L, 7L);
        ok(postJson(o + "/workflows/" + wf1 + "/publish", admin, Map.of("notes", "trial")));   // goes live without paying
        // one trial per organization
        assertThat(ok(getAs(o + "/workflows/" + wf2 + "/plan", admin)).get("trialDays").asInt()).isZero();
        assertThat(code(postJson(o + "/workflows/" + wf2 + "/plan/trial", admin, Map.of()))).isEqualTo(409);
        // review times: a real number once there are reviews, null before
        assertThat(ok(getAs("/api/v1/connect/review-times", admin)).has("reviews")).isTrue();
        jdbc.update("update connect_setting set value = '0' where key = 'workflow_trial_days'");
    }
}
