package com.exiwave.it;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;

import java.nio.charset.StandardCharsets;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;

/** Round 8 parity without LiveKit configured: chat summaries, message yourself, and voice chats being unavailable. */
class Round8IT extends AbstractIT {
    private static final String CT = Base64.getEncoder().encodeToString("opaque".getBytes(StandardCharsets.UTF_8));

    private static Map<String, Object> msg(String from, String text) {
        return Map.of("from", from, "text", text, "at", "2026-11-02T09:00:00Z");
    }

    // ------------------------------------------------------------------ summaries

    @Test
    void summarize_withoutProvider_says409_afterValidation() throws Exception {
        Session me = signUp();
        JsonNode r = body(postJson("/api/v1/assistant/summarize", me, Map.of("messages", List.of(msg("Ravi", "Meet at 6?"), msg("Asha", "Yes")), "lang", "te"))
                .andExpect(status(409)).andReturn());
        assertThat(r.get("errorCode").asText()).isEqualTo("INVALID_STATE");
        assertThat(r.get("message").asText()).isEqualTo("Summaries aren't available right now.");
        // language is optional
        postJson("/api/v1/assistant/summarize", me, Map.of("messages", List.of(msg("Ravi", "hi")))).andExpect(status(409));

        // validation first
        postJson("/api/v1/assistant/summarize", me, Map.of("messages", List.of())).andExpect(status(400));
        postJson("/api/v1/assistant/summarize", me, Map.of()).andExpect(status(400));
        List<Map<String, Object>> tooMany = new ArrayList<>();
        for (int i = 0; i < 201; i++) tooMany.add(msg("A", "m" + i));
        postJson("/api/v1/assistant/summarize", me, Map.of("messages", tooMany)).andExpect(status(400));
        List<Map<String, Object>> twoHundred = tooMany.subList(0, 200);
        postJson("/api/v1/assistant/summarize", me, Map.of("messages", twoHundred)).andExpect(status(409));
        postJson("/api/v1/assistant/summarize", me, Map.of("messages", List.of(msg("A", "x".repeat(10_000)), msg("B", "y".repeat(10_001)))))
                .andExpect(status(400));
        postJson("/api/v1/assistant/summarize", me, Map.of("messages", List.of(msg("A", "hi")), "lang", "not a language")).andExpect(status(400));
        postJson("/api/v1/assistant/summarize", me, Map.of("messages", List.of(Map.of("text", "no sender")))).andExpect(status(400));
        postJson("/api/v1/assistant/summarize", me, Map.of("messages", List.of(Map.of("from", "A")))).andExpect(status(400));
        // signed-in only
        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post("/api/v1/assistant/summarize")
                .contentType("application/json").content("{\"messages\":[{\"from\":\"A\",\"text\":\"b\"}]}")).andExpect(status(401));
    }

    // ------------------------------------------------------------------ message yourself

    private List<JsonNode> sync(Session s) throws Exception {
        List<JsonNode> out = new ArrayList<>();
        data(getAs("/api/v1/messages/sync?limit=200", s).andExpect(status(200)).andReturn()).get("envelopes").forEach(out::add);
        return out;
    }

    @Test
    void messageYourself_reachesMyOtherDeviceOnly_evenWithStrictPrivacy() throws Exception {
        Session phone = signUp();
        Session web = signIn(phone.phone(), null, "WEB");
        Session other = signUp();
        // the strictest settings and a block on someone else must not stop notes to yourself
        patchJson("/api/v1/privacy/policy", phone, Map.of("messageBase", "NOBODY")).andExpect(status(200));
        putJson("/api/v1/contacts/blocks/" + other.userId(), phone, Map.of()).andExpect(status(200));

        JsonNode sent = data(postJson("/api/v1/messages/direct", phone, Map.of("recipientUserId", phone.userId().toString(), "clientMessageId", "self-1",
                "contentType", "text", "ciphertext", CT)).andExpect(status(200)).andReturn());
        assertThat(sent.get("queuedDevices").asInt()).isEqualTo(1);
        assertThat(sent.get("duplicate").asBoolean()).isFalse();

        List<JsonNode> onWeb = sync(web).stream().filter(e -> "self-1".equals(e.path("clientMessageId").asText())).toList();
        assertThat(onWeb).hasSize(1);
        assertThat(onWeb.get(0).get("senderId").asText()).isEqualTo(phone.userId().toString());
        assertThat(onWeb.get(0).get("senderDeviceId").asText()).isEqualTo(phone.deviceId().toString());
        assertThat(onWeb.get(0).get("ciphertext").asText()).isEqualTo(CT);
        assertThat(sync(phone)).noneMatch(e -> "self-1".equals(e.path("clientMessageId").asText()));

        // and the other way round, from the web device
        postJson("/api/v1/messages/direct", web, Map.of("recipientUserId", web.userId().toString(), "clientMessageId", "self-2",
                "contentType", "text", "ciphertext", CT)).andExpect(status(200));
        assertThat(sync(phone)).anyMatch(e -> "self-2".equals(e.path("clientMessageId").asText()));
        assertThat(sync(web)).noneMatch(e -> "self-2".equals(e.path("clientMessageId").asText()));

        // a retry is idempotent
        JsonNode again = data(postJson("/api/v1/messages/direct", phone, Map.of("recipientUserId", phone.userId().toString(), "clientMessageId", "self-1",
                "contentType", "text", "ciphertext", CT)).andExpect(status(200)).andReturn());
        assertThat(again.get("duplicate").asBoolean()).isTrue();

        // acking it on the web sends no receipt back to me
        JsonNode env = onWeb.get(0);
        postJson("/api/v1/messages/ack", web, Map.of("acks", List.of(Map.of("envelopeId", env.get("envelopeId").asText(), "state", "READ")))).andExpect(status(200));
        assertThat(sync(phone)).noneMatch(e -> "receipt".equals(e.path("contentType").asText()));

        // policies still apply to everyone else: the blocked person can't be messaged
        postJson("/api/v1/messages/direct", phone, Map.of("recipientUserId", other.userId().toString(), "clientMessageId", "o-1",
                "contentType", "text", "ciphertext", CT)).andExpect(status(403));
        // and the person I blocked gets "sent" (one tick) but nothing reaches me (15 Dec, like WhatsApp)
        postJson("/api/v1/messages/direct", other, Map.of("recipientUserId", phone.userId().toString(), "clientMessageId", "o-2",
                "contentType", "text", "ciphertext", CT)).andExpect(status(200));
        assertThat(sync(phone)).noneMatch(e -> "o-2".equals(e.path("clientMessageId").asText()));
    }

    @Test
    void messageYourself_withOneDevice_isAccepted() throws Exception {
        Session solo = signUp();
        JsonNode sent = data(postJson("/api/v1/messages/direct", solo, Map.of("recipientUserId", solo.userId().toString(), "clientMessageId", "note-1",
                "contentType", "text", "ciphertext", CT)).andExpect(status(200)).andReturn());
        assertThat(sent.get("queuedDevices").asInt()).isZero();
        assertThat(sync(solo)).noneMatch(e -> "note-1".equals(e.path("clientMessageId").asText()));
        // reserved types stay reserved
        postJson("/api/v1/messages/direct", solo, Map.of("recipientUserId", solo.userId().toString(), "clientMessageId", "note-2",
                "contentType", "receipt", "ciphertext", CT)).andExpect(status(400));
    }

    // ------------------------------------------------------------------ voice chats without LiveKit

    @Test
    void voiceChat_withoutLiveKit_is409ForMembers_403ForOthers() throws Exception {
        Session owner = signUp(), member = signUp(), stranger = signUp();
        String g = data(postJson("/api/v1/groups", owner, Map.of("name", "Book club", "inviteUserIds", List.of(member.userId())))
                .andExpect(status(200)).andReturn()).get("id").asText();
        JsonNode r = body(postJson("/api/v1/groups/" + g + "/voice-chat", member).andExpect(status(409)).andReturn());
        assertThat(r.get("message").asText()).isEqualTo("Voice chats aren't available right now.");
        assertThat(data(getAs("/api/v1/groups/" + g + "/voice-chat", owner).andExpect(status(200)).andReturn()).get("active").asBoolean()).isFalse();
        postJson("/api/v1/groups/" + g + "/voice-chat", stranger).andExpect(status(403));
        getAs("/api/v1/groups/" + g + "/voice-chat", stranger).andExpect(status(403));
        deleteAs("/api/v1/groups/" + g + "/voice-chat/me", stranger).andExpect(status(403));
    }
}
