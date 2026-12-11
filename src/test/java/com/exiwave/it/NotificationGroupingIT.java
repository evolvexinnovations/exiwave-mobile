package com.exiwave.it;

import com.exiwave.notifications.NotificationRepositories;
import com.exiwave.notifications.PushOutbox;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

import java.util.HashMap;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * 11 Dec (owner): message pushes to a closed app carry the chat's unread count (one banner per chat that
 * updates - "3 new messages" - instead of one per message) and the chat's name, unless the person chose
 * "Nothing" for notification previews. Never the message text.
 */
class NotificationGroupingIT extends AbstractIT {
    @Autowired NotificationRepositories.Outbox outbox;
    @Autowired ObjectMapper mapper;

    private UUID send(Session from, Session to) throws Exception {
        Map<String, Object> per = new HashMap<>();
        data(getAs("/api/v1/messages/keys/" + to.userId(), from).andExpect(status(200)).andReturn()).get("devices")
                .forEach(d -> per.put(d.get("deviceId").asText(), "c2VhbGVk"));
        return UUID.fromString(data(postJson("/api/v1/messages/direct", from, Map.of("recipientUserId", to.userId(), "clientMessageId", "ng-" + UUID.randomUUID(),
                "contentType", "text", "ciphertext", "ZTJlZQ==", "deviceCiphertexts", per)).andExpect(status(200)).andReturn()).get("envelopeId").asText());
    }

    private JsonNode pushData(Session to, UUID envelopeId) throws Exception {
        long deadline = System.currentTimeMillis() + 5_000;
        while (System.currentTimeMillis() < deadline) {
            Optional<PushOutbox> p = outbox.findAll().stream()
                    .filter(o -> o.getUserId().equals(to.userId()) && o.getDedupeKey().contains(envelopeId.toString())).findFirst();
            if (p.isPresent()) return mapper.readTree(p.get().getDataJson());
            Thread.sleep(100);
        }
        throw new AssertionError("no push queued");
    }

    @Test
    void countAndNameOnClosedAppPushes_andNothingMeansNoName() throws Exception {
        Session a = signUp(), b = signUp();
        patchJson("/api/v1/users/me", a, Map.of("displayName", "Gowthami")).andExpect(status(200));
        putJson("/api/v1/devices/me/push-token", b, Map.of("pushToken", "ExponentPushToken[ng-" + UUID.randomUUID() + "]", "provider", "EXPO")).andExpect(status(200));

        assertThat(data(getAs("/api/v1/notifications/preferences", b).andExpect(status(200)).andReturn()).get("previewLevel").asText()).isEqualTo("FULL");
        JsonNode first = pushData(b, send(a, b));
        assertThat(first.get("unread").asText()).isEqualTo("1");
        assertThat(first.get("chatName").asText()).isEqualTo("Gowthami");
        send(a, b);
        JsonNode third = pushData(b, send(a, b));
        assertThat(third.get("unread").asText()).isEqualTo("3");
        assertThat(third.has("text")).isFalse();

        patchJson("/api/v1/notifications/preferences", b, Map.of("previewLevel", "none")).andExpect(status(200));
        assertThat(data(getAs("/api/v1/notifications/preferences", b).andReturn()).get("previewLevel").asText()).isEqualTo("NONE");
        JsonNode hidden = pushData(b, send(a, b));
        assertThat(hidden.has("chatName")).isFalse();
        assertThat(hidden.get("unread").asText()).isEqualTo("4");

        patchJson("/api/v1/notifications/preferences", b, Map.of("previewLevel", "loud")).andExpect(status(400));
    }
}
