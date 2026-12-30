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
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * 28 Dec 2026: a client frame larger than 8 KB (here ~25 KB: 350 message acks, like marking a busy chat
 * as read) must not close the socket. Before WebSocketContainerConfig, Tomcat's 8 KB text buffer closed it
 * with 1009 and the client missed realtime messages until it reconnected.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
class LargeFrameWebSocketIT {

    @Autowired private TestRestTemplate rest;
    @Autowired private ObjectMapper json;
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

    /** Signs up over real HTTP (OTP flow, dev-code from application-test.yml) and returns the access token. */
    private String signUp(String ip) {
        String phone = "+9197" + RUN + String.format("%04d", (int) (Math.random() * 10000));
        HttpHeaders h = new HttpHeaders();
        h.setContentType(MediaType.APPLICATION_JSON);
        h.set("X-Forwarded-For", ip);
        rest.postForEntity("/api/v1/auth/otp/request", new HttpEntity<>(Map.of("phoneNumber", phone), h), JsonNode.class);
        var resp = rest.postForEntity("/api/v1/auth/otp/verify",
                new HttpEntity<>(Map.of("phoneNumber", phone, "code", "123456",
                        "device", Map.of("name", "Pixel", "platform", "ANDROID", "appVersion", "1.0.0")), h), JsonNode.class);
        assertThat(resp.getStatusCode()).isEqualTo(HttpStatus.OK);
        return resp.getBody().get("data").get("token").asText();
    }

    @Test
    void aTwentyFiveKilobyteAckFrameKeepsTheSocketOpen() throws Exception {
        String token = signUp("203.0.113." + (RUN % 250 + 1));
        WebSocketStompClient stomp = new WebSocketStompClient(new StandardWebSocketClient());
        stomp.setTaskScheduler(new ConcurrentTaskScheduler());
        stomp.setMessageConverter(new org.springframework.messaging.converter.MappingJackson2MessageConverter());
        stomp.setInboundMessageSizeLimit(256 * 1024);

        CompletableFuture<Throwable> broken = new CompletableFuture<>();
        StompSessionHandlerAdapter handler = new StompSessionHandlerAdapter() {
            @Override public void handleTransportError(StompSession s, Throwable e) { broken.complete(e); }
        };
        StompHeaders connectHeaders = new StompHeaders();
        connectHeaders.add("Authorization", "Bearer " + token);
        StompSession session = stomp.connectAsync("ws://localhost:" + port + "/ws", new WebSocketHttpHeaders(), connectHeaders, handler)
                .get(10, TimeUnit.SECONDS);
        session.subscribe(com.exiwave.realtime.StompAuthInterceptor.EVENTS_QUEUE, new StompSessionHandlerAdapter() {});

        java.util.List<Map<String, String>> list = new java.util.ArrayList<>();
        for (int i = 0; i < 350; i++) list.add(Map.of("envelopeId", java.util.UUID.randomUUID().toString(), "state", "READ"));
        Map<String, Object> acks = Map.of("acks", list);
        assertThat(json.writeValueAsString(acks).length()).isGreaterThan(20_000);
        StompHeaders send = new StompHeaders();
        send.setDestination("/app/messages/ack");
        send.setContentType(org.springframework.util.MimeTypeUtils.APPLICATION_JSON);
        session.send(send, acks);

        // Before the fix the server closed the socket (1009) within a second or two.
        Throwable err = null;
        try { err = broken.get(4, TimeUnit.SECONDS); } catch (java.util.concurrent.TimeoutException expected) { /* still open */ }
        assertThat(err).as("the socket must survive a large frame").isNull();
        assertThat(session.isConnected()).isTrue();
        session.disconnect();
    }
}
