package com.exiwave.it;

import com.exiwave.notifications.NotificationRepositories;
import com.exiwave.notifications.PushOutbox;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * A chat message to a phone whose app is closed queues a push. A muted chat still queues one, but
 * as the silent "message.sync" wake-up (no banner), so the phone fetches the message and the sender
 * gets the "delivered" tick.
 */
class ChatPushWakeUpIT extends AbstractIT {
    @Autowired NotificationRepositories.Outbox outbox;

    private UUID send(Session from, Session to) throws Exception {
        Map<String, Object> per = new HashMap<>();
        data(getAs("/api/v1/messages/keys/" + to.userId(), from).andExpect(status(200)).andReturn()).get("devices")
                .forEach(d -> per.put(d.get("deviceId").asText(), "c2VhbGVk"));
        return UUID.fromString(data(postJson("/api/v1/messages/direct", from, Map.of("recipientUserId", to.userId(), "clientMessageId", "wk-" + UUID.randomUUID(),
                "contentType", "text", "ciphertext", "ZTJlZQ==", "deviceCiphertexts", per)).andExpect(status(200)).andReturn()).get("envelopeId").asText());
    }

    private Optional<PushOutbox> pushFor(Session to, UUID envelopeId) throws InterruptedException {
        long deadline = System.currentTimeMillis() + 5_000;
        while (System.currentTimeMillis() < deadline) {
            Optional<PushOutbox> p = outbox.findAll().stream()
                    .filter(o -> o.getUserId().equals(to.userId()) && o.getDedupeKey().contains(envelopeId.toString())).findFirst();
            if (p.isPresent()) return p;
            Thread.sleep(100);
        }
        return Optional.empty();
    }

    @Test
    void mutedChatGetsASilentWakeUpInsteadOfNothing() throws Exception {
        Session a = signUp(), b = signUp();
        putJson("/api/v1/devices/me/push-token", b, Map.of("pushToken", "ExponentPushToken[wk-" + UUID.randomUUID() + "]", "provider", "EXPO")).andExpect(status(200));

        UUID first = send(a, b);
        assertThat(pushFor(b, first)).as("normal chat push").get().extracting(PushOutbox::getType).isEqualTo("message.new");

        patchJson("/api/v1/chat-settings/direct:" + a.userId(), b, Map.of("mutedUntil", -1)).andExpect(status(200));
        UUID second = send(a, b);
        PushOutbox muted = pushFor(b, second).orElseThrow(() -> new AssertionError("muted chat queued no wake-up"));
        assertThat(muted.getType()).isEqualTo("message.sync");

        List<String> types = outbox.findAll().stream().filter(o -> o.getUserId().equals(b.userId())).map(PushOutbox::getType).toList();
        assertThat(types).containsExactlyInAnyOrder("message.new", "message.sync");
    }
}
