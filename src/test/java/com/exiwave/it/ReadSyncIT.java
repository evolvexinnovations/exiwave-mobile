package com.exiwave.it;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** Reading a chat on the phone clears it on the linked ExiWave Web too (and the other way round). */
class ReadSyncIT extends AbstractIT {
    @Autowired JdbcTemplate jdbc;

    private String send(Session from, Session to) throws Exception {
        Map<String, Object> per = new HashMap<>();
        data(getAs("/api/v1/messages/keys/" + to.userId(), from).andExpect(status(200)).andReturn()).get("devices")
                .forEach(d -> per.put(d.get("deviceId").asText(), "c2VhbGVk"));
        return data(postJson("/api/v1/messages/direct", from, Map.of("recipientUserId", to.userId(), "clientMessageId", "rs-" + UUID.randomUUID(),
                "contentType", "text", "ciphertext", "ZTJlZQ==", "deviceCiphertexts", per)).andExpect(status(200)).andReturn()).get("envelopeId").asText();
    }

    private List<JsonNode> sync(Session s) throws Exception {
        List<JsonNode> out = new ArrayList<>();
        data(getAs("/api/v1/messages/sync?limit=100", s).andExpect(status(200)).andReturn()).get("envelopes").forEach(out::add);
        return out;
    }

    private void ack(Session s, String envelopeId, String state) throws Exception {
        postJson("/api/v1/messages/ack", s, Map.of("acks", List.of(Map.of("envelopeId", envelopeId, "state", state)))).andExpect(status(200));
    }

    @Test
    void readOnPhoneTellsMyWeb() throws Exception {
        Session ravi = signUp();
        Session meeraPhone = signUp();
        Session meeraWeb = signIn(meeraPhone.phone(), null, "WEB");
        String env = send(ravi, meeraPhone);

        // Both of Meera's devices get it; the web only marks it delivered.
        assertThat(sync(meeraWeb)).anyMatch(e -> e.get("envelopeId").asText().equals(env));
        ack(meeraWeb, env, "DELIVERED");
        assertThat(sync(meeraPhone)).anyMatch(e -> e.get("envelopeId").asText().equals(env));
        ack(meeraPhone, env, "READ");

        // The web now gets a read-self notice naming that envelope; the phone (the reader) gets none.
        JsonNode notice = sync(meeraWeb).stream().filter(e -> "read-self".equals(e.get("contentType").asText())).findFirst().orElseThrow();
        String payload = new String(Base64.getDecoder().decode(notice.get("ciphertext").asText()), StandardCharsets.UTF_8);
        JsonNode items = json.readTree(payload).get("items");
        assertThat(items).hasSize(1);
        assertThat(items.get(0).get("envelopeId").asText()).isEqualTo(env);
        assertThat(sync(meeraPhone)).noneMatch(e -> "read-self".equals(e.get("contentType").asText()));

        // Read-self is a system type: clients can't send it themselves.
        postJson("/api/v1/messages/direct", meeraPhone, Map.of("recipientUserId", ravi.userId(), "clientMessageId", "x-" + UUID.randomUUID(),
                "contentType", "read-self", "ciphertext", "ZTJlZQ==", "deviceCiphertexts", Map.of())).andExpect(status(400));
    }

    @Test
    void deliveredOnlyAcksDoNotSync() throws Exception {
        Session ravi = signUp();
        Session meeraPhone = signUp();
        Session meeraWeb = signIn(meeraPhone.phone(), null, "WEB");
        String env = send(ravi, meeraPhone);
        sync(meeraPhone);
        ack(meeraPhone, env, "DELIVERED");
        sync(meeraWeb);
        assertThat(sync(meeraWeb)).noneMatch(e -> "read-self".equals(e.get("contentType").asText()));
    }

    /** 5 Dec (owner): a group that doesn't collect read receipts still clears the unread on my ExiWave Web. */
    @Test
    void readInGroupWithoutReadReceiptsStillTellsMyWeb() throws Exception {
        Session owner = signUp();
        Session meeraPhone = signUp();
        Session meeraWeb = signIn(meeraPhone.phone(), null, "WEB");
        String groupId = data(postJson("/api/v1/groups", owner, Map.of("name", "No ticks", "inviteUserIds", List.of(meeraPhone.userId())))
                .andExpect(status(200)).andReturn()).get("id").asText();
        jdbc.update("insert into group_member (id, group_id, user_id, role, joined_at) values (?, ?::uuid, ?, 'MEMBER', now()) on conflict (group_id, user_id) do nothing",
                UUID.randomUUID(), groupId, meeraPhone.userId());
        patchJson("/api/v1/groups/" + groupId + "/settings", owner, Map.of("trackReadReceipts", false)).andExpect(status(200));
        String env = data(postJson("/api/v1/messages/group", owner, Map.of("groupId", groupId, "clientMessageId", "g-" + UUID.randomUUID(), "contentType", "text", "ciphertext", "ZTJlZQ=="))
                .andExpect(status(200)).andReturn()).get("envelopeId").asText();

        assertThat(sync(meeraWeb)).anyMatch(e -> e.get("envelopeId").asText().equals(env));
        ack(meeraWeb, env, "DELIVERED");
        // The phone saves it (PERSISTED, as the app does), then the person opens the chat (READ).
        assertThat(sync(meeraPhone)).anyMatch(e -> e.get("envelopeId").asText().equals(env));
        ack(meeraPhone, env, "PERSISTED");
        ack(meeraPhone, env, "READ");

        JsonNode notice = sync(meeraWeb).stream().filter(e -> "read-self".equals(e.get("contentType").asText())).findFirst().orElseThrow();
        JsonNode items = json.readTree(new String(Base64.getDecoder().decode(notice.get("ciphertext").asText()), StandardCharsets.UTF_8)).get("items");
        assertThat(items.get(0).get("envelopeId").asText()).isEqualTo(env);
        // Still no read receipt for the sender (the group's choice holds).
        assertThat(jdbc.queryForObject("select state from message_delivery where envelope_id = ?::uuid and recipient_device_id = ?", String.class, env, meeraPhone.deviceId()))
                .isEqualTo("PERSISTED");
    }
}
