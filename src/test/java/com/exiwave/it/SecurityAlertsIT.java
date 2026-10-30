package com.exiwave.it;

import com.exiwave.common.crypto.Hashing;
import com.exiwave.connect.business.AgentKeyMaterial;
import com.exiwave.connect.business.X3dh;
import com.exiwave.connect.conversation.BusinessChatRuntime;
import com.exiwave.connect.domain.ConnectEnums.PlatformRole;
import com.exiwave.connect.domain.ConnectRepositories;
import com.exiwave.connect.domain.PlatformAdmin;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;

import java.time.Instant;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

/**
 * Milestone 6 (E2E-3, synthetic data): a bank's fraud system posts a signed event; a workflow rule decides it is
 * worth an alert; the linked customer gets "Was this you?" in the bank's chat and answers "No"; the bank's team gets
 * a HIGH task. Covers linking with a one-time code, replay protection, rules, unlinking and the never-ask-for-OTP rule.
 */
class SecurityAlertsIT extends AbstractIT {
    @Autowired ConnectRepositories.PlatformAdmins platformAdmins;
    @Autowired BusinessChatRuntime runtime;
    @Autowired JdbcTemplate jdbc;

    final class Customer {
        final Session s;
        final AgentKeyMaterial keys = AgentKeyMaterial.generate();
        Customer(Session s) throws Exception {
            this.s = s;
            ok(putJson("/api/v1/devices/me/keys", s, Map.of("identityKey", keys.identityKey(), "signedPrekey", keys.signedPrekey(), "oneTimePrekeys", List.of())));
        }
        void send(UUID biz, Map<String, Object> body) throws Exception {
            Map<String, String> per = new LinkedHashMap<>();
            Map<String, Object> b = new LinkedHashMap<>(body);
            b.put("sentAt", Instant.now().toString());
            for (JsonNode d : ok(getAs("/api/v1/messages/keys/" + biz, s)).get("devices"))
                per.put(d.get("deviceId").asText(), X3dh.seal(keys.sender(), X3dh.Bundle.parse(d.get("deviceId").asText(), d.get("identityKey").asText(), d.get("signedPrekey").asText(), null, d.get("keyVersion").asInt()), json.writeValueAsString(b)));
            ok(postJson("/api/v1/messages/direct", s, Map.of("recipientUserId", biz, "clientMessageId", "c-" + UUID.randomUUID(), "contentType", "text", "ciphertext", "ZTJlZQ==", "deviceCiphertexts", per)));
        }
        List<JsonNode> await(UUID bizAccount, UUID bizUser, int n) throws Exception {
            List<JsonNode> got = new ArrayList<>();
            long until = System.currentTimeMillis() + 20_000;
            while (System.currentTimeMillis() < until && got.size() < n) {
                runtime.drain(bizAccount);
                List<Map<String, Object>> acks = new ArrayList<>();
                for (JsonNode e : ok(getAs("/api/v1/messages/sync?limit=50", s)).get("envelopes")) {
                    acks.add(Map.of("envelopeId", e.get("envelopeId").asText(), "state", "READ"));
                    if ("text".equals(e.get("contentType").asText()) && bizUser.toString().equals(e.get("senderId").asText()))
                        got.add(json.readTree(X3dh.open(new X3dh.ReceiverKeys(keys.ikBoxSecret(), kv -> keys.spkSecret()), e.get("ciphertext").asText())));
                }
                if (!acks.isEmpty()) ok(postJson("/api/v1/messages/ack", s, Map.of("acks", acks)));
                if (got.size() < n) Thread.sleep(150);
            }
            got.sort(Comparator.comparing(j -> j.get("sentAt").asText()));
            return got;
        }
    }

    JsonNode ok(org.springframework.test.web.servlet.ResultActions r) throws Exception {
        var res = r.andReturn();
        assertThat(res.getResponse().getStatus()).as(res.getResponse().getContentAsString()).isEqualTo(200);
        return data(res);
    }
    int code(org.springframework.test.web.servlet.ResultActions r) throws Exception { return r.andReturn().getResponse().getStatus(); }
    static Map<String, Object> node(String id, String type, Map<String, Object> cfg) {
        Map<String, Object> n = new LinkedHashMap<>();
        n.put("id", id); n.put("type", type); n.put("label", id); n.put("position", Map.of("x", 0, "y", 0)); n.put("config", cfg);
        return n;
    }
    static Map<String, Object> edge(String from, String to, String port) { return Map.of("id", from + "-" + to, "source", from, "target", to, "sourceHandle", port); }

    JsonNode hook(String token, String secret, String eventId, String body) throws Exception {
        String ts = String.valueOf(Instant.now().getEpochSecond());
        return data(mvc.perform(post("/api/v1/public/connect/hooks/" + token).header("X-ExiWave-Timestamp", ts).header("X-ExiWave-Signature", "sha256=" + Hashing.hmacSha256Hex(secret, ts + "." + body))
                .header("Idempotency-Key", eventId).contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(status(200)).andReturn());
    }

    JsonNode finished(String o, Session admin, String execId) throws Exception {
        for (int i = 0; i < 100; i++) {
            JsonNode e = ok(getAs(o + "/executions/" + execId, admin));
            String st = e.path("execution").path("status").asText(e.path("status").asText());
            if (!st.equals("QUEUED") && !st.equals("RUNNING")) return e;
            Thread.sleep(150);
        }
        throw new AssertionError("execution did not finish");
    }

    @Test
    void fraudEvent_alertsTheLinkedCustomer_whoSaysNo_andTheBankGetsATask() throws Exception {
        Session platform = signUp();
        platformAdmins.save(new PlatformAdmin(platform.userId(), PlatformRole.SUPER_ADMIN, null, Instant.now()));
        Session admin = signUp();
        String orgId = ok(postJson("/api/v1/admin/organizations", platform, Map.of("name", "Test Bank " + UUID.randomUUID().toString().substring(0, 5), "category", "BUSINESS", "adminPhoneNumber", admin.phone()))).get("id").asText();
        ok(postJson("/api/v1/connect/invitations/" + ok(getAs("/api/v1/connect/invitations", admin)).get(0).get("id").asText() + "/accept", admin));
        String o = "/api/v1/connect/orgs/" + orgId;
        JsonNode bizView = ok(postJson(o + "/business-accounts", admin, Map.of("handle", "bank" + UUID.randomUUID().toString().substring(0, 6), "displayName", "Test Bank")));
        String biz = bizView.get("id").asText();
        UUID bizId = UUID.fromString(biz), bizUser = UUID.fromString(bizView.get("userId").asText());

        // ---- the rule: card payments above ₹10,000 alert the customer and ask "Was this you?"
        Map<String, Object> def = Map.of("nodes", List.of(
                node("t", "TRIGGER_WEBHOOK", Map.of()),
                node("big", "CONDITION", Map.of("match", "ALL", "conditions", List.of(Map.of("field", "input.amount", "op", "GT", "value", 10000)))),
                node("alert", "SEND_ALERT", Map.of("businessAccountId", biz, "customerRef", "{{input.customerId}}", "severity", "HIGH", "title", "Card payment",
                        "message", "₹{{input.amount}} paid at {{input.merchant}} with your card ending {{input.last4}}.", "askConfirmation", true, "eventRef", "{{input.eventId}}"))),
                "edges", List.of(edge("t", "big", "out"), edge("big", "alert", "true")));
        JsonNode created = ok(postJson(o + "/workflows", admin, Map.of("name", "Card alerts", "definition", def)));
        assertThat(created.get("validation").get("valid").asBoolean()).as(created.get("validation").toString()).isTrue();
        String wf = created.get("workflow").get("id").asText();
        String endpoint = ok(postJson(o + "/workflows/" + wf + "/publish", admin, Map.of())).get("trigger").get("endpoint").asText();
        String token = endpoint.substring(endpoint.lastIndexOf('/') + 1);
        String secret = ok(postJson(o + "/workflows/" + wf + "/webhook/reveal", admin)).get("secret").asText();

        // an alert that asks the customer to send an OTP is refused at build time
        Map<String, Object> phishy = Map.of("nodes", List.of(node("t", "TRIGGER_WEBHOOK", Map.of()),
                node("a", "SEND_ALERT", Map.of("businessAccountId", biz, "customerRef", "x", "title", "Verify", "message", "Please reply with the OTP we sent to confirm."))),
                "edges", List.of(edge("t", "a", "out")));
        assertThat(ok(postJson(o + "/workflows", admin, Map.of("name", "Phishy", "definition", phishy))).get("validation").toString()).contains("never ask for an OTP");

        // ---- the customer links their account with a one-time code from the bank (API key, as the bank's app would)
        String apiKey = ok(postJson(o + "/api-keys", admin, Map.of("name", "core banking"))).get("apiKey").asText();
        JsonNode codeResp = data(mvc.perform(post("/api/v1/public/connect/customer-links/codes").header("X-ExiWave-Key", apiKey).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("businessAccountId", biz, "customerRef", "CUST-1001")))).andExpect(status(200)).andReturn());
        String code = codeResp.get("code").asText();
        assertThat(codeResp.get("deepLink").asText()).startsWith("exiwave://b/bank").contains("?link=" + code);
        Customer c = new Customer(signUp());
        ok(patchJson("/api/v1/privacy/policy", c.s, Map.of("messageBase", "CONTACTS_ONLY")));
        c.send(bizUser, Map.of("text", "LINK WRON-GCOD"));
        assertThat(c.await(bizId, bizUser, 2).get(1).get("text").asText()).contains("not valid");
        c.send(bizUser, Map.of("text", "link " + code.toLowerCase().replace("-", "")));
        assertThat(c.await(bizId, bizUser, 1).get(0).get("text").asText()).startsWith("Linked.").contains("never ask you for an OTP");
        c.send(bizUser, Map.of("text", "LINK " + code));                       // one use only
        assertThat(c.await(bizId, bizUser, 1).get(0).get("text").asText()).contains("not valid");
        assertThat(ok(getAs(o + "/customer-links", admin)).get("items").get(0).get("externalRef").asText()).isEqualTo("CUST-1001");

        // two days later (the 24-hour reply window is long closed): the link alone lets the bank reach the customer
        jdbc.update("update business_customer set last_inbound_at = now() - interval '2 days' where customer_user_id = ?::uuid", c.s.userId().toString());

        // ---- the fraud system posts a big card payment (signed, timestamped, with an event id)
        String event = "{\"eventId\":\"evt-9001\",\"customerId\":\"CUST-1001\",\"amount\":25000,\"merchant\":\"QuickMart\",\"last4\":\"4242\"}";
        JsonNode accepted = hook(token, secret, "evt-9001", event);
        finished(o, admin, accepted.get("executionId").asText());
        List<JsonNode> alert = c.await(bizId, bizUser, 1);
        JsonNode buttons = alert.get(0).get("bbuttons");
        assertThat(buttons.get("text").asText()).contains("Card payment").contains("₹25000 paid at QuickMart").contains("will never ask for your OTP");
        assertThat(buttons.get("token").asText()).startsWith("alert:");
        String no = buttons.get("buttons").get(1).get("id").asText();
        assertThat(no).matches("ax_[0-9a-f]{32}_n");

        // the same event again (replay or retry) does not alert twice
        assertThat(hook(token, secret, "evt-9001", event).get("duplicate").asBoolean()).isTrue();
        // a small payment does not alert
        finished(o, admin, hook(token, secret, "evt-9002", "{\"eventId\":\"evt-9002\",\"customerId\":\"CUST-1001\",\"amount\":120,\"merchant\":\"Tea\",\"last4\":\"4242\"}").get("executionId").asText());

        // ---- "No, it wasn't me" → the bank's team gets a HIGH task; answering twice changes nothing
        c.send(bizUser, Map.of("kind", "bselect", "text", "No, it wasn't me", "bselect", Map.of("id", no, "token", buttons.get("token").asText())));
        assertThat(c.await(bizId, bizUser, 1).get(0).get("text").asText()).contains("team has been alerted");
        JsonNode alerts = ok(getAs(o + "/alerts", admin)).get("items");
        assertThat(alerts).hasSize(1);
        assertThat(alerts.get(0).get("status").asText()).isEqualTo("DENIED");
        assertThat(alerts.get(0).get("eventRef").asText()).isEqualTo("evt-9001");
        JsonNode task = ok(getAs(o + "/tasks?status=OPEN", admin)).get("items").get(0);
        assertThat(task.get("priority").asText()).isEqualTo("HIGH");
        assertThat(task.get("title").asText()).contains("wasn't them");
        c.send(bizUser, Map.of("kind", "bselect", "text", "Yes", "bselect", Map.of("id", no.replace("_n", "_y"))));
        assertThat(c.await(bizId, bizUser, 1).get(0).get("text").asText()).contains("already answered");
        // the bank's system reads the answer over the API
        JsonNode viaApi = data(mvc.perform(get("/api/v1/public/connect/alerts/" + alerts.get(0).get("id").asText()).header("X-ExiWave-Key", apiKey)).andExpect(status(200)).andReturn());
        assertThat(viaApi.get("status").asText()).isEqualTo("DENIED");
        // no message text is stored in the clear
        assertThat(jdbc.queryForObject("select body_enc from security_alert where id = ?::uuid", String.class, alerts.get(0).get("id").asText())).doesNotContain("QuickMart");

        // ---- an unknown customer number is not delivered (and says why); STOP ALERTS unlinks
        finished(o, admin, hook(token, secret, "evt-9003", "{\"eventId\":\"evt-9003\",\"customerId\":\"CUST-404\",\"amount\":50000,\"merchant\":\"X\",\"last4\":\"1\"}").get("executionId").asText());
        c.send(bizUser, Map.of("text", "stop alerts"));
        assertThat(c.await(bizId, bizUser, 1).get(0).get("text").asText()).contains("won't get security alerts");
        finished(o, admin, hook(token, secret, "evt-9004", "{\"eventId\":\"evt-9004\",\"customerId\":\"CUST-1001\",\"amount\":50000,\"merchant\":\"Y\",\"last4\":\"4242\"}").get("executionId").asText());
        Map<String, String> reasons = new HashMap<>();
        for (JsonNode a : ok(getAs(o + "/alerts", admin)).get("items")) reasons.put(a.get("eventRef").asText(), a.path("notDeliveredReason").asText("-"));
        assertThat(reasons).containsEntry("evt-9003", "NOT_LINKED").containsEntry("evt-9004", "NOT_LINKED").containsEntry("evt-9001", "-");
        assertThat(ok(getAs(o + "/customer-links", admin)).get("items").get(0).get("status").asText()).isEqualTo("REVOKED");
    }
}
