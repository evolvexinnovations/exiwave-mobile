package com.exiwave.it;

import com.exiwave.notifications.NotificationRepositories;
import com.exiwave.notifications.PushOutbox;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

/**
 * 30 Dec (owner: old photos/stickers "unavailable" on the web): the web asks MY phone for a file the relay no longer
 * has ("media-request" to myself). The phone gets it — woken by a silent push if the app is closed — uploads a fresh
 * copy addressed to myself, and the web downloads it; the copy goes once both have it.
 */
class MediaHandoff1230IT extends AbstractIT {
    @Autowired NotificationRepositories.Outbox outbox;

    /** To myself, sealed for my other device only (as both apps do). */
    private UUID sendToSelf(Session from, Session myOtherDevice, String type) throws Exception {
        Map<String, Object> per = new HashMap<>(Map.of(myOtherDevice.deviceId().toString(), "c2VhbGVk"));
        return UUID.fromString(data(postJson("/api/v1/messages/direct", from, Map.of("recipientUserId", from.userId(), "clientMessageId", "mh-" + UUID.randomUUID(),
                "contentType", type, "ciphertext", "ZTJlZQ==", "deviceCiphertexts", per)).andExpect(status(200)).andReturn()).get("envelopeId").asText());
    }

    private Optional<PushOutbox> pushFor(Session to, UUID envelopeId) throws InterruptedException {
        long deadline = System.currentTimeMillis() + 4_000;
        while (System.currentTimeMillis() < deadline) {
            Optional<PushOutbox> p = outbox.findAll().stream()
                    .filter(o -> o.getUserId().equals(to.userId()) && o.getDedupeKey().contains(envelopeId.toString())).findFirst();
            if (p.isPresent()) return p;
            Thread.sleep(100);
        }
        return Optional.empty();
    }

    @Test
    void webAsksPhone_phoneWokenSilently_freshCopyReachesWeb_thenGone() throws Exception {
        Session phone = signUp();
        Session web = signIn(phone.phone(), null, "WEB");
        putJson("/api/v1/devices/me/push-token", phone, Map.of("pushToken", "ExponentPushToken[mh-" + UUID.randomUUID() + "]", "provider", "EXPO")).andExpect(status(200));

        // web → my phone: the request arrives, with only the silent wake-up (no banner)
        UUID req = sendToSelf(web, phone, "media-request");
        List<String> onPhone = new java.util.ArrayList<>();
        data(getAs("/api/v1/messages/sync?limit=200", phone).andExpect(status(200)).andReturn()).get("envelopes")
                .forEach(e -> onPhone.add(e.get("contentType").asText()));
        assertThat(onPhone).contains("media-request");
        PushOutbox wake = pushFor(phone, req).orElseThrow(() -> new AssertionError("phone not woken"));
        assertThat(wake.getType()).isEqualTo("message.sync");

        // phone → myself: a fresh sealed copy; the phone has it already
        byte[] cipher = "sealed copy".getBytes();
        JsonNode t = data(postJson("/api/v1/transfers", phone, Map.of("recipientUserId", phone.userId(), "fileName", "attachment.bin", "contentType", "application/octet-stream", "size", cipher.length)).andExpect(status(200)).andReturn());
        String id = t.get("id").asText();
        mvc.perform(auth(put("/api/v1/transfers/" + id + "/content").contentType(MediaType.APPLICATION_OCTET_STREAM).content(cipher), phone)).andExpect(status(200));
        postJson("/api/v1/transfers/" + id + "/complete", phone).andExpect(status(200));

        // the reply to my web is silent too (and wakes nobody: it's for the web)
        UUID reply = sendToSelf(phone, web, "media-reply");
        assertThat(pushFor(web, reply)).isEmpty();

        // the web still gets the copy, says done → gone
        byte[] onWeb = mvc.perform(auth(get("/api/v1/transfers/" + id + "/content"), web)).andExpect(status(200)).andReturn().getResponse().getContentAsByteArray();
        assertThat(onWeb).isEqualTo(cipher);
        postJson("/api/v1/transfers/" + id + "/complete", web).andExpect(status(200));
        mvc.perform(auth(get("/api/v1/transfers/" + id + "/content"), web)).andExpect(status(409));
    }
}
