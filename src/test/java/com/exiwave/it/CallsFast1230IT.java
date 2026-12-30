package com.exiwave.it;

import com.exiwave.notifications.NotificationRepositories;
import com.exiwave.notifications.PushOutbox;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.TestPropertySource;

import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * 30 Dec (owner): "when i initiate any call … the opposite person is receiving call very late" - a call push goes out
 * as soon as it's saved (here the regular dispatch round is switched off, so only that path can send it); and
 * "if i pick the call on ExiWave Web the ring should stop on mobile" - joining a group call on one device sends my other
 * devices a stop-ringing push.
 */
@TestPropertySource(properties = {
        "exiwave.push.dispatch-initial-delay=PT10M",
        "exiwave.calls.livekit.url=wss://livekit.test.invalid",
        "exiwave.calls.livekit.api-key=test-key",
        "exiwave.calls.livekit.api-secret=test-secret-test-secret-test-secret-0123456789"})
class CallsFast1230IT extends AbstractIT {
    @Autowired NotificationRepositories.Outbox outbox;
    @Autowired JdbcTemplate jdbc;

    private Optional<PushOutbox> push(UUID userId, String type, java.util.function.Predicate<PushOutbox> ok, long waitMs) throws InterruptedException {
        long deadline = System.currentTimeMillis() + waitMs;
        while (System.currentTimeMillis() < deadline) {
            Optional<PushOutbox> p = outbox.findAll().stream().filter(o -> o.getUserId().equals(userId) && type.equals(o.getType()) && ok.test(o)).findFirst();
            if (p.isPresent()) return p;
            Thread.sleep(50);
        }
        return Optional.empty();
    }

    private void token(Session s) throws Exception {
        putJson("/api/v1/devices/me/push-token", s, Map.of("pushToken", "ExponentPushToken[cf-" + UUID.randomUUID() + "]", "provider", "EXPO")).andExpect(status(200));
    }

    @Test
    void callPushIsSentAtOnce() throws Exception {
        Session a = signUp(), b = signUp();
        token(b);
        postJson("/api/v1/contacts", b, Map.of("userId", a.userId())).andExpect(status(200));
        postJson("/api/v1/calls", a, Map.of("calleeId", b.userId(), "media", "AUDIO")).andExpect(status(200));
        // Sent (or tried - the test has no real Expo) within a few seconds, with the regular round switched off.
        assertThat(push(b.userId(), "call.incoming", o -> !"PENDING".equals(o.getState()) || o.getAttempts() > 0, 4_000)).as("call push went out at once").isPresent();

    }

    @Test
    void joiningAGroupCallOnTheWebStopsThePhoneRinging() throws Exception {
        Session owner = signUp(), phone = signUp();
        Session web = signIn(phone.phone(), null, "WEB");
        token(phone);
        String g = data(postJson("/api/v1/groups", owner, Map.of("name", "Ring stop", "memberIds", List.of(phone.userId()))).andExpect(status(200)).andReturn()).get("id").asText();
        jdbc.update("insert into group_member (id, group_id, user_id, role, joined_at) values (?, ?::uuid, ?, 'MEMBER', now()) on conflict (group_id, user_id) do nothing",
                UUID.randomUUID(), g, phone.userId());
        JsonNode started = data(postJson("/api/v1/groups/" + g + "/call", owner, Map.of("media", "AUDIO")).andExpect(status(200)).andReturn());
        String callId = started.get("call").get("id").asText();
        assertThat(push(phone.userId(), "call.group", o -> true, 4_000)).as("the phone was rung").isPresent();

        postJson("/api/v1/group-calls/" + callId + "/join", web).andExpect(status(200));
        PushOutbox stop = push(phone.userId(), "call.cancelled", o -> phone.deviceId().equals(o.getDeviceId()) && (!"PENDING".equals(o.getState()) || o.getAttempts() > 0), 4_000)
                .orElseThrow(() -> new AssertionError("no stop-ringing push sent to the phone"));
        assertThat(stop.getDataJson()).contains(callId);
        // none for the web device that answered
        assertThat(push(phone.userId(), "call.cancelled", o -> web.deviceId().equals(o.getDeviceId()), 300)).isEmpty();
    }
}
