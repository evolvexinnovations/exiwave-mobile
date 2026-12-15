package com.exiwave.it;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;

import java.util.Base64;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

class PrivacyMessagingIT extends AbstractIT {
    private static final String CT = Base64.getEncoder().encodeToString("opaque-ciphertext".getBytes());

    private Map<String, Object> msg(Session to, String clientId) {
        return Map.of("recipientUserId", to.userId(), "clientMessageId", clientId, "contentType", "text", "ciphertext", CT);
    }

    @Test
    void blockOverridesMessagingAndKeyFetch_andUnblockRestoresIt() throws Exception {
        Session a = signUp();
        Session b = signUp();
        // B's default message policy is EVERYONE: A can message B
        postJson("/api/v1/messages/direct", a, msg(b, "m1")).andExpect(status(200));
        // B blocks A
        putJson("/api/v1/contacts/blocks/" + a.userId(), b, Map.of()).andExpect(status(200));
        // 15 Dec (owner): the blocked sender's message looks sent (one tick) and is never delivered.
        JsonNode sent = data(postJson("/api/v1/messages/direct", a, msg(b, "m2")).andExpect(status(200)).andReturn());
        assertThat(sent.get("envelopeId").asText()).isNotBlank();
        postJson("/api/v1/messages/direct", a, msg(b, "m2")).andExpect(status(200));   // a retry is just a duplicate
        assertThat(syncIds(b)).contains("m1").doesNotContain("m2");
        getAs("/api/v1/messages/keys/" + b.userId(), a).andExpect(status(403));
        // The sender only learns yes/no, never why
        JsonNode check = data(getAs("/api/v1/privacy/check?userId=" + b.userId() + "&channel=MESSAGE", a).andExpect(status(200)).andReturn());
        assertThat(check.get("allowed").asBoolean()).isFalse();
        assertThat(check.has("reason")).isFalse();
        // The blocked party cannot be messaged by the blocker either
        postJson("/api/v1/messages/direct", b, msg(a, "m3")).andExpect(status(403));
        deleteAs("/api/v1/contacts/blocks/" + a.userId(), b).andExpect(status(200));
        postJson("/api/v1/messages/direct", a, msg(b, "m4")).andExpect(status(200));
    }

    private java.util.List<String> syncIds(Session s) throws Exception {
        java.util.List<String> out = new java.util.ArrayList<>();
        for (JsonNode e : data(getAs("/api/v1/messages/sync?limit=200", s).andExpect(status(200)).andReturn()).get("envelopes"))
            out.add(e.get("clientMessageId").asText());
        return out;
    }

    @Test
    void policyChangesApplyImmediatelyAcrossRequests() throws Exception {
        Session a = signUp();
        Session b = signUp();
        patchJson("/api/v1/privacy/policy", b, Map.of("messageBase", "CONTACTS_ONLY")).andExpect(status(200));
        postJson("/api/v1/messages/direct", a, msg(b, "x1")).andExpect(status(403));
        postJson("/api/v1/contacts", b, Map.of("userId", a.userId())).andExpect(status(200));   // B adds A as a contact
        postJson("/api/v1/messages/direct", a, msg(b, "x2")).andExpect(status(200));
        patchJson("/api/v1/privacy/policy", b, Map.of("messageBase", "NOBODY")).andExpect(status(200));
        postJson("/api/v1/messages/direct", a, msg(b, "x3")).andExpect(status(403));
        // Calls are independent from messages: calls default CONTACTS_ONLY and A is a contact
        JsonNode call = data(postJson("/api/v1/calls", a, Map.of("calleeId", b.userId(), "media", "AUDIO")).andExpect(status(200)).andReturn());
        assertThat(call.get("state").asText()).isEqualTo("RINGING");
        postJson("/api/v1/calls/" + call.get("id").asText() + "/end", a).andExpect(status(200));
        // Optimistic concurrency on policy updates
        JsonNode pol = data(getAs("/api/v1/privacy/policy", b).andReturn());
        JsonNode conflict = body(patchJson("/api/v1/privacy/policy", b, Map.of("expectedVersion", pol.get("version").asLong() - 1, "dndEnabled", true)).andExpect(status(409)).andReturn());
        assertThat(conflict.get("errorCode").asText()).isEqualTo("CONFLICT");
    }

    @Test
    void deliveryLifecycle_idempotency_andServerCopyDeletion() throws Exception {
        Session a = signUp();
        Session b = signUp();
        JsonNode sent = data(postJson("/api/v1/messages/direct", a, msg(b, "life-1")).andExpect(status(200)).andReturn());
        assertThat(sent.get("queuedDevices").asInt()).isEqualTo(1);
        assertThat(sent.get("duplicate").asBoolean()).isFalse();
        // retry with the same clientMessageId does not create a second message
        JsonNode dup = data(postJson("/api/v1/messages/direct", a, msg(b, "life-1")).andExpect(status(200)).andReturn());
        assertThat(dup.get("duplicate").asBoolean()).isTrue();
        assertThat(dup.get("envelopeId").asText()).isEqualTo(sent.get("envelopeId").asText());

        JsonNode sync = data(getAs("/api/v1/messages/sync", b).andExpect(status(200)).andReturn());
        assertThat(sync.get("envelopes")).hasSize(1);
        JsonNode env = sync.get("envelopes").get(0);
        assertThat(env.get("ciphertext").asText()).isEqualTo(CT);
        assertThat(env.get("senderId").asText()).isEqualTo(a.userId().toString());
        assertThat(env.get("state").asText()).isEqualTo("QUEUED");
        // A's other devices: none, so sync for A has nothing
        assertThat(data(getAs("/api/v1/messages/sync", a).andReturn()).get("envelopes")).isEmpty();

        String envelopeId = env.get("envelopeId").asText();
        postJson("/api/v1/messages/ack", b, Map.of("acks", List.of(Map.of("envelopeId", envelopeId, "state", "PERSISTED")))).andExpect(status(200));
        assertThat(data(getAs("/api/v1/messages/sync", b).andReturn()).get("envelopes")).isEmpty();
        // The sender gets a receipt envelope (metadata only)
        JsonNode receipts = data(getAs("/api/v1/messages/sync", a).andReturn());
        assertThat(receipts.get("envelopes")).hasSize(1);
        assertThat(receipts.get("envelopes").get(0).get("contentType").asText()).isEqualTo("receipt");
        String receiptJson = new String(Base64.getDecoder().decode(receipts.get("envelopes").get(0).get("ciphertext").asText()));
        assertThat(receiptJson).contains("\"state\":\"PERSISTED\"").contains(envelopeId);
        // Saved but not yet read: the (metadata) record stays until it is read or expires, so the read
        // receipt can still reach the sender (see ReadAfterSaveIT).
    }

    @Test
    void oversizedAndMalformedEnvelopesAreRejected() throws Exception {
        Session a = signUp();
        Session b = signUp();
        String big = Base64.getEncoder().encodeToString(new byte[70_000]);
        JsonNode e = body(postJson("/api/v1/messages/direct", a, Map.of("recipientUserId", b.userId(), "clientMessageId", "big", "contentType", "text", "ciphertext", big))
                .andExpect(status(413)).andReturn());
        assertThat(e.get("errorCode").asText()).isEqualTo("PAYLOAD_TOO_LARGE");
        body(postJson("/api/v1/messages/direct", a, Map.of("recipientUserId", b.userId(), "clientMessageId", "bad", "contentType", "text", "ciphertext", "***"))
                .andExpect(status(400)).andReturn());
        body(postJson("/api/v1/messages/direct", a, Map.of("recipientUserId", b.userId(), "clientMessageId", "sys", "contentType", "receipt", "ciphertext", CT))
                .andExpect(status(400)).andReturn());
    }

    private static java.util.List<JsonNode> userEnvelopes(JsonNode envelopes) {
        java.util.List<JsonNode> out = new java.util.ArrayList<>();
        envelopes.forEach(e -> { if (!"group-event".equals(e.get("contentType").asText()) && !"receipt".equals(e.get("contentType").asText())) out.add(e); });
        return out;
    }

    @Test
    void groupMembershipDoesNotBypassBlocks() throws Exception {
        Session a = signUp();
        Session b = signUp();
        Session c = signUp();
        JsonNode g = data(postJson("/api/v1/groups", a, Map.of("name", "Trip", "inviteUserIds", List.of(b.userId(), c.userId()))).andExpect(status(200)).andReturn());
        String groupId = g.get("id").asText();
        // Invitees are added straight away (WhatsApp-style): no pending invitation, already members.
        for (Session s : List.of(b, c)) {
            JsonNode inv = data(getAs("/api/v1/groups/invites", s).andReturn());
            assertThat(inv.get("items")).isEmpty();
            JsonNode mine = data(getAs("/api/v1/groups", s).andExpect(status(200)).andReturn());
            assertThat(mine.get("items").toString()).contains(groupId);
        }
        putJson("/api/v1/contacts/blocks/" + a.userId(), c, Map.of()).andExpect(status(200));   // C blocks A
        JsonNode sent = data(postJson("/api/v1/messages/group", a, Map.of("groupId", groupId, "clientMessageId", "g1", "contentType", "text", "ciphertext", CT)).andExpect(status(200)).andReturn());
        assertThat(sent.get("queuedDevices").asInt()).isEqualTo(1);   // only B
        // Count real messages only: members also (correctly) receive queued "group-event" system envelopes.
        assertThat(userEnvelopes(data(getAs("/api/v1/messages/sync", b).andReturn()).get("envelopes"))).hasSize(1);
        assertThat(userEnvelopes(data(getAs("/api/v1/messages/sync", c).andReturn()).get("envelopes"))).isEmpty();
        // non-member cannot post
        Session d = signUp();
        postJson("/api/v1/messages/group", d, Map.of("groupId", groupId, "clientMessageId", "g2", "contentType", "text", "ciphertext", CT)).andExpect(status(403));
        // a member cannot change another user's privacy via the group: only group roles exist
        putJson("/api/v1/groups/" + groupId + "/members/" + b.userId() + "/role", c, Map.of("role", "ADMIN")).andExpect(status(403));
    }

    @Test
    void contactDiscoveryMatchesHashedNumbersAndIsRateLimited() throws Exception {
        Session a = signUp();
        Session b = signUp();
        String digest = com.exiwave.common.crypto.Hashing.sha256Hex(b.phone());
        JsonNode r = data(postJson("/api/v1/contacts/discover", a, Map.of("digests", List.of(digest, "0".repeat(64)))).andExpect(status(200)).andReturn());
        assertThat(r.get("matches")).hasSize(1);
        assertThat(r.get("matches").get(0).get("userId").asText()).isEqualTo(b.userId().toString());
        assertThat(r.get("matches").get(0).has("phone")).isFalse();
        for (int i = 0; i < 19; i++) postJson("/api/v1/contacts/discover", a, Map.of("digests", List.of(digest))).andExpect(status(200));
        JsonNode limited = body(postJson("/api/v1/contacts/discover", a, Map.of("digests", List.of(digest))).andExpect(status(429)).andReturn());
        assertThat(limited.get("errorCode").asText()).isEqualTo("RATE_LIMITED");
    }

    @Test
    void idempotencyKeyReplaysStoredResponse() throws Exception {
        Session a = signUp();
        var r1 = mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post("/api/v1/lists")
                .header("Authorization", "Bearer " + a.token()).header("Idempotency-Key", "k-1").contentType("application/json").content("{\"name\":\"Weekend\"}"))
                .andExpect(status(200)).andReturn();
        var r2 = mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post("/api/v1/lists")
                .header("Authorization", "Bearer " + a.token()).header("Idempotency-Key", "k-1").contentType("application/json").content("{\"name\":\"Weekend\"}"))
                .andExpect(status(200)).andReturn();
        assertThat(data(r2).get("id").asText()).isEqualTo(data(r1).get("id").asText());
        assertThat(r2.getResponse().getHeader("Idempotent-Replayed")).isEqualTo("true");
        assertThat(data(getAs("/api/v1/lists", a).andReturn()).get("totalItems").asInt()).isEqualTo(1);
    }
}
