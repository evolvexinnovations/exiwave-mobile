package com.exiwave.it;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.simp.stomp.StompHeaders;
import org.springframework.messaging.simp.stomp.StompSession;
import org.springframework.messaging.simp.stomp.StompSessionHandlerAdapter;
import org.springframework.scheduling.concurrent.ConcurrentTaskScheduler;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.web.socket.WebSocketHttpHeaders;
import org.springframework.web.socket.client.standard.StandardWebSocketClient;
import org.springframework.web.socket.messaging.WebSocketStompClient;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.PostgreSQLContainer;

import java.util.Map;
import java.util.UUID;
import com.exiwave.realtime.PresenceService;
import org.springframework.http.HttpMethod;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * 30 Dec (owner: "when i am in home screen of my mobile i am not getting notification of groups and chats"): when the
 * app leaves the screen the phone sends {"state":"background"}; the device then counts as offline for notifications
 * (real banners instead of a silent wake-up a frozen app never shows), even though its socket is still open.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
class AppBackgroundPresence1230IT {

    @Autowired private TestRestTemplate rest;
    @Autowired private PresenceService presence;
    @LocalServerPort private int port;

    private static final int RUN = (int) (Math.random() * 9000) + 1000;

    @DynamicPropertySource
    static void props(DynamicPropertyRegistry r) {
        String dbUrl = System.getenv("EXIWAVE_TEST_DB_URL");
        if (dbUrl != null) {
            r.add("spring.datasource.url", () -> dbUrl);
            r.add("spring.datasource.username", () -> System.getenv().getOrDefault("EXIWAVE_TEST_DB_USERNAME", "exiwave"));
            r.add("spring.datasource.password", () -> System.getenv().getOrDefault("EXIWAVE_TEST_DB_PASSWORD", "exiwave"));
        } else {
            PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>("postgres:16-alpine");
            postgres.start();
            r.add("spring.datasource.url", postgres::getJdbcUrl);
            r.add("spring.datasource.username", postgres::getUsername);
            r.add("spring.datasource.password", postgres::getPassword);
        }
        String redisHost = System.getenv("EXIWAVE_TEST_REDIS_HOST");
        String redisCluster = System.getenv("EXIWAVE_TEST_REDIS_CLUSTER"); // 29 Dec: cluster mode (see AbstractIT)
        if (redisCluster != null && !redisCluster.isBlank()) {
            r.add("spring.data.redis.cluster.nodes", () -> redisCluster);
        } else if (redisHost != null) {
            r.add("spring.data.redis.host", () -> redisHost);
            r.add("spring.data.redis.port", () -> System.getenv().getOrDefault("EXIWAVE_TEST_REDIS_PORT", "6379"));
        } else {
            GenericContainer<?> redis = new GenericContainer<>("redis:7-alpine").withExposedPorts(6379);
            redis.start();
            r.add("spring.data.redis.host", redis::getHost);
            r.add("spring.data.redis.port", () -> redis.getMappedPort(6379));
        }
    }

    private String signUp(String ip) {
        String phone = "+9196" + RUN + String.format("%04d", (int) (Math.random() * 10000));
        HttpHeaders h = new HttpHeaders();
        h.setContentType(MediaType.APPLICATION_JSON);
        h.set("X-Forwarded-For", ip);
        rest.postForEntity("/api/v1/auth/otp/request", new HttpEntity<>(Map.of("phoneNumber", phone), h), JsonNode.class);
        var resp = rest.postForEntity("/api/v1/auth/otp/verify",
                new HttpEntity<>(Map.of("phoneNumber", phone, "code", "123456",
                        "device", Map.of("name", "vivo", "platform", "ANDROID", "appVersion", "1.0.0")), h), JsonNode.class);
        assertThat(resp.getStatusCode()).isEqualTo(HttpStatus.OK);
        return resp.getBody().get("data").get("token").asText();
    }

    private UUID myDevice(String token) {
        HttpHeaders h = new HttpHeaders();
        h.setBearerAuth(token);
        JsonNode list = rest.exchange("/api/v1/devices", HttpMethod.GET, new HttpEntity<>(h), JsonNode.class).getBody().get("data");
        for (JsonNode d : list) if (d.get("current").asBoolean()) return UUID.fromString(d.get("id").asText());
        throw new AssertionError("no current device");
    }

    private void send(StompSession s, String state) {
        StompHeaders send = new StompHeaders();
        send.setDestination("/app/presence/app-state");
        send.setContentType(org.springframework.util.MimeTypeUtils.APPLICATION_JSON);
        s.send(send, Map.of("state", state));
    }

    private boolean waitOnline(UUID device, boolean want) throws InterruptedException {
        long end = System.currentTimeMillis() + 5_000;
        while (System.currentTimeMillis() < end) { if (presence.isDeviceOnline(device) == want) return true; Thread.sleep(50); }
        return false;
    }

    @Test
    void backgroundCountsAsOfflineForNotifications_activeAndReconnectUndoIt() throws Exception {
        String token = signUp("203.0.113." + (RUN % 250 + 1));
        UUID device = myDevice(token);
        WebSocketStompClient stomp = new WebSocketStompClient(new StandardWebSocketClient());
        stomp.setTaskScheduler(new ConcurrentTaskScheduler());
        stomp.setMessageConverter(new org.springframework.messaging.converter.MappingJackson2MessageConverter());
        StompHeaders connectHeaders = new StompHeaders();
        connectHeaders.add("Authorization", "Bearer " + token);
        StompSession session = stomp.connectAsync("ws://localhost:" + port + "/ws", new WebSocketHttpHeaders(), connectHeaders, new StompSessionHandlerAdapter() {})
                .get(10, TimeUnit.SECONDS);
        assertThat(waitOnline(device, true)).isTrue();

        send(session, "background");
        assertThat(waitOnline(device, false)).as("app in the background: notifications as if offline").isTrue();
        assertThat(session.isConnected()).isTrue();
        assertThat(presence.instanceFor(device)).as("the socket itself is still routed").isNotNull();

        send(session, "active");
        assertThat(waitOnline(device, true)).isTrue();

        send(session, "background");
        assertThat(waitOnline(device, false)).isTrue();
        session.disconnect();
        assertThat(waitOnline(device, false)).isTrue();
        // reconnecting (the app opened again) clears it
        StompSession again = stomp.connectAsync("ws://localhost:" + port + "/ws", new WebSocketHttpHeaders(), connectHeaders, new StompSessionHandlerAdapter() {})
                .get(10, TimeUnit.SECONDS);
        assertThat(waitOnline(device, true)).isTrue();
        again.disconnect();
    }
}
