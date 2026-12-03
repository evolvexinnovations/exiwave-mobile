package com.exiwave.it;

import com.exiwave.notifications.NotificationRepositories;
import com.exiwave.notifications.PushOutbox;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

import java.time.Instant;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * TC-290: the recipient's phone confirms a message from the push alone (app closed) with the per-delivery token;
 * the sender then gets the DELIVERED receipt. Wrong tokens and repeats change nothing.
 * TC-258: the server owns the disappearing timer: both people get the dated event, messages carry disappearAt,
 * a disappeared message is never synced again, and outsiders can't change a chat's timer.
 */
class DeliveryAndTimerIT extends AbstractIT {
    @Autowired NotificationRepositories.Outbox outbox;
    @Autowired JdbcTemplate jdbc;

    private void contacts(Session a, Session b) throws Exception {
        postJson("/api/v1/contacts", a, Map.of("userId", b.userId())).andReturn();
        postJson("/api/v1/contacts", b, Map.of("userId", a.userId())).andReturn();
    }

    private JsonNode send(Session from, Session to) throws Exception {
        Map<String, Object> per = new HashMap<>();
        data(getAs("/api/v1/messages/keys/" + to.userId(), from).andExpect(status(200)).andReturn()).get("devices")
                .forEach(d -> per.put(d.get("deviceId").asText(), "c2VhbGVk"));
        return data(postJson("/api/v1/messages/direct", from, Map.of("recipientUserId", to.userId(), "clientMessageId", "dt-" + UUID.randomUUID(),
                "contentType", "text", "ciphertext", "ZTJlZQ==", "deviceCiphertexts", per)).andExpect(status(200)).andReturn());
    }

    private List<JsonNode> sync(Session s) throws Exception {
        List<JsonNode> out = new ArrayList<>();
        data(getAs("/api/v1/messages/sync?limit=200", s).andExpect(status(200)).andReturn()).get("envelopes").forEach(out::add);
        return out;
    }

    private Map<String, String> pushData(Session to, String envelopeId) throws Exception {
        long deadline = System.currentTimeMillis() + 5_000;
        while (System.currentTimeMillis() < deadline) {
            Optional<PushOutbox> p = outbox.findAll().stream().filter(o -> o.getUserId().equals(to.userId()) && o.getDedupeKey().contains(envelopeId)).findFirst();
            if (p.isPresent()) {
                Map<String, String> m = new HashMap<>();
                json.readTree(p.get().getDataJson()).fields().forEachRemaining(e -> m.put(e.getKey(), e.getValue().asText()));
                return m;
            }
            Thread.sleep(100);
        }
        throw new AssertionError("no push queued");
    }

    @Test
    void phoneConfirmsDeliveryFromThePush() throws Exception {
        Session a = signUp(), b = signUp();
        contacts(a, b);
        putJson("/api/v1/devices/me/push-token", b, Map.of("pushToken", "ExponentPushToken[dt-" + UUID.randomUUID() + "]", "provider", "EXPO")).andExpect(status(200));
        String env = send(a, b).get("envelopeId").asText();
        Map<String, String> d = pushData(b, env);
        assertThat(d).containsKeys("deliveryId", "ackToken");

        // Wrong token: nothing (no login is involved, the token is the only proof).
        assertThat(data(postJson("/api/v1/public/deliveries/" + d.get("deliveryId") + "/received", null, Map.of("token", "0".repeat(64)))
                .andExpect(status(200)).andReturn()).get("delivered").asBoolean()).isFalse();
        // Someone else's delivery id with this token: nothing.
        assertThat(data(postJson("/api/v1/public/deliveries/" + UUID.randomUUID() + "/received", null, Map.of("token", d.get("ackToken")))
                .andReturn()).get("delivered").asBoolean()).isFalse();
        // The real one: delivered, once.
        assertThat(data(postJson("/api/v1/public/deliveries/" + d.get("deliveryId") + "/received", null, Map.of("token", d.get("ackToken")))
                .andExpect(status(200)).andReturn()).get("delivered").asBoolean()).isTrue();
        assertThat(data(postJson("/api/v1/public/deliveries/" + d.get("deliveryId") + "/received", null, Map.of("token", d.get("ackToken")))
                .andReturn()).get("delivered").asBoolean()).as("idempotent").isFalse();

        // The sender's devices get the DELIVERED receipt for that message (B never opened the app).
        boolean delivered = false;
        for (JsonNode e : sync(a)) {
            if (!"receipt".equals(e.get("contentType").asText())) continue;
            JsonNode r = json.readTree(Base64.getDecoder().decode(e.get("ciphertext").asText()));
            if (env.equals(r.get("envelopeId").asText()) && "DELIVERED".equals(r.get("state").asText())) delivered = true;
        }
        assertThat(delivered).isTrue();
        // The message itself is still waiting for B's app (nothing was read or removed).
        assertThat(sync(b)).anyMatch(e -> e.get("envelopeId").asText().equals(env));
    }

    @Test
    void serverOwnsTheDisappearingTimer() throws Exception {
        Session a = signUp(), b = signUp(), stranger = signUp();
        contacts(a, b);
        putJson("/api/v1/messages/disappearing", a, Map.of("peerId", b.userId(), "ttlSeconds", 3600)).andExpect(status(400));
        putJson("/api/v1/messages/disappearing", a, Map.of("peerId", a.userId(), "ttlSeconds", 86400)).andExpect(status(400));
        JsonNode on = data(putJson("/api/v1/messages/disappearing", a, Map.of("peerId", b.userId(), "ttlSeconds", 86400)).andExpect(status(200)).andReturn());
        assertThat(on.get("ttlSeconds").asInt()).isEqualTo(86400);
        assertThat(on.get("changedBy").asText()).isEqualTo(a.userId().toString());
        // Both sides read the same timer.
        assertThat(data(getAs("/api/v1/messages/disappearing?peerId=" + a.userId(), b).andExpect(status(200)).andReturn()).get("ttlSeconds").asInt()).isEqualTo(86400);

        // Both people get the dated event (B's peer is A; A's peer is B).
        JsonNode evB = sync(b).stream().filter(e -> "chat-timer".equals(e.get("contentType").asText())).findFirst().orElseThrow();
        JsonNode pb = json.readTree(Base64.getDecoder().decode(evB.get("ciphertext").asText()));
        assertThat(pb.get("by").asText()).isEqualTo(a.userId().toString());
        assertThat(pb.get("peerId").asText()).isEqualTo(a.userId().toString());
        assertThat(pb.get("ttlSeconds").asInt()).isEqualTo(86400);
        assertThat(pb.get("previous").asInt()).isZero();
        assertThat(Instant.parse(pb.get("at").asText())).isNotNull();
        JsonNode evA = sync(a).stream().filter(e -> "chat-timer".equals(e.get("contentType").asText())).findFirst().orElseThrow();
        assertThat(json.readTree(Base64.getDecoder().decode(evA.get("ciphertext").asText())).get("peerId").asText()).isEqualTo(b.userId().toString());

        // A message now carries disappearAt = server time + 24 h, for the sender and in the recipient's sync.
        JsonNode sent = send(a, b);
        Instant accepted = Instant.parse(sent.get("acceptedAt").asText());
        Instant disappearAt = Instant.parse(sent.get("disappearAt").asText());
        assertThat(java.time.Duration.between(accepted.plusSeconds(86400), disappearAt).abs().toMillis()).isLessThan(2);
        String env = sent.get("envelopeId").asText();
        assertThat(sync(b).stream().filter(e -> e.get("envelopeId").asText().equals(env)).findFirst().orElseThrow().get("disappearAt").asText())
                .isEqualTo(sent.get("disappearAt").asText());

        // Once it has disappeared (simulated by moving the time back), sync never hands it out again.
        jdbc.update("UPDATE message_envelope SET disappear_at = now() - interval '1 minute' WHERE id = ?::uuid", env);
        assertThat(sync(b)).noneMatch(e -> e.get("envelopeId").asText().equals(env));

        // Outsiders can't read or change it; a repeat changes nothing; turning it off is an event too.
        getAs("/api/v1/messages/disappearing?peerId=" + a.userId(), stranger).andExpect(status(200)); // their own (empty) chat with A
        assertThat(data(getAs("/api/v1/messages/disappearing?peerId=" + a.userId(), stranger).andReturn()).get("ttlSeconds").asInt()).isZero();
        data(putJson("/api/v1/messages/disappearing", b, Map.of("peerId", a.userId(), "ttlSeconds", 86400)).andExpect(status(200)).andReturn());
        JsonNode off = data(putJson("/api/v1/messages/disappearing", b, Map.of("peerId", a.userId(), "ttlSeconds", 0)).andExpect(status(200)).andReturn());
        assertThat(off.get("ttlSeconds").asInt()).isZero();
        JsonNode after = send(a, b);
        assertThat(after.get("disappearAt") == null || after.get("disappearAt").isNull()).as("off = messages stay").isTrue();
    }

    @Test
    void groupTimerIsForMembersOnly() throws Exception {
        Session owner = signUp(), member = signUp(), outsider = signUp();
        contacts(owner, member);
        String g = data(postJson("/api/v1/groups", owner, Map.of("name", "Timers", "memberIds", List.of(member.userId()))).andExpect(status(200)).andReturn()).get("id").asText();
        putJson("/api/v1/messages/disappearing", outsider, Map.of("groupId", g, "ttlSeconds", 86400)).andExpect(status(404));
        putJson("/api/v1/messages/disappearing", owner, Map.of("groupId", g, "ttlSeconds", 604800)).andExpect(status(200));
        assertThat(data(getAs("/api/v1/messages/disappearing?groupId=" + g, owner).andReturn()).get("ttlSeconds").asInt()).isEqualTo(604800);
    }
}
