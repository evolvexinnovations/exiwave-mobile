package com.exiwave.it;

import static org.assertj.core.api.Assertions.assertThat;

import com.exiwave.notifications.NotificationRepositories;
import com.exiwave.notifications.PushOutbox;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

/** 18 Dec (owner: the call banner said "Someone is calling you"): the call push carries the caller's name. */
class CallPushNameIT extends AbstractIT {
    @Autowired NotificationRepositories.Outbox outbox;
    @Autowired org.springframework.jdbc.core.JdbcTemplate jdbc;

    private Optional<PushOutbox> pushFor(Session to, String type) throws InterruptedException {
        long deadline = System.currentTimeMillis() + 5_000;
        while (System.currentTimeMillis() < deadline) {
            Optional<PushOutbox> p = outbox.findAll().stream().filter(o -> o.getUserId().equals(to.userId()) && type.equals(o.getType())).findFirst();
            if (p.isPresent()) return p;
            Thread.sleep(100);
        }
        return Optional.empty();
    }

    @Test
    void incomingCallPushNamesTheCaller() throws Exception {
        Session a = signUp(), b = signUp();
        jdbc.update("update app_user set display_name = 'Gowthami' where id = ?", a.userId());
        putJson("/api/v1/devices/me/push-token", b, Map.of("pushToken", "ExponentPushToken[cn-" + UUID.randomUUID() + "]", "provider", "EXPO")).andExpect(status(200));
        postJson("/api/v1/contacts", b, Map.of("userId", a.userId())).andExpect(status(200));
        postJson("/api/v1/calls", a, Map.of("calleeId", b.userId(), "media", "AUDIO")).andExpect(status(200));
        PushOutbox p = pushFor(b, "call.incoming").orElseThrow(() -> new AssertionError("no call push"));
        assertThat(p.getDataJson()).contains("\"callerName\":\"Gowthami\"");
    }
}
