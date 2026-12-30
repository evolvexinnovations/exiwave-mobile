package com.exiwave.it;

import com.exiwave.ExiWaveApplication;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.boot.web.context.WebServerApplicationContext;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.messaging.simp.stomp.StompFrameHandler;
import org.springframework.messaging.simp.stomp.StompHeaders;
import org.springframework.messaging.simp.stomp.StompSession;
import org.springframework.messaging.simp.stomp.StompSessionHandlerAdapter;
import org.springframework.scheduling.concurrent.ConcurrentTaskScheduler;
import org.springframework.web.socket.WebSocketHttpHeaders;
import org.springframework.web.socket.client.standard.StandardWebSocketClient;
import org.springframework.web.socket.messaging.WebSocketStompClient;

import java.lang.reflect.Type;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * 29 Dec (auto-scaling): production runs several backend copies behind the load balancer, sharing one Redis
 * (ElastiCache Serverless, cluster mode). A phone's socket lives on ONE copy while the sender's request can land
 * on ANOTHER; the live frame must cross over through Redis pub/sub. This starts two real copies against the same
 * database and Redis cluster and checks exactly that. Runs only with EXIWAVE_TEST_REDIS_CLUSTER (and a real DB).
 */
@EnabledIfEnvironmentVariable(named = "EXIWAVE_TEST_REDIS_CLUSTER", matches = ".+")
class TwoInstanceRealtimeIT {

    private static ConfigurableApplicationContext one;
    private static ConfigurableApplicationContext two;
    private static final int RUN = (int) (Math.random() * 9000) + 1000;

    private static ConfigurableApplicationContext start(String instanceId) {
        // Command-line arguments outrank application-test.yml (builder "properties" would not).
        return new SpringApplicationBuilder(ExiWaveApplication.class).profiles("test").run(
                "--server.port=0",
                "--spring.datasource.url=" + System.getenv("EXIWAVE_TEST_DB_URL"),
                "--spring.datasource.username=" + System.getenv().getOrDefault("EXIWAVE_TEST_DB_USERNAME", "exiwave"),
                "--spring.datasource.password=" + System.getenv().getOrDefault("EXIWAVE_TEST_DB_PASSWORD", "exiwave"),
                "--spring.data.redis.cluster.nodes=" + System.getenv("EXIWAVE_TEST_REDIS_CLUSTER"),
                "--exiwave.realtime.instance-id=" + instanceId);
    }

    private static int port(ConfigurableApplicationContext c) {
        return ((WebServerApplicationContext) c).getWebServer().getPort();
    }

    @AfterAll
    static void stop() {
        if (two != null) two.close();
        if (one != null) one.close();
    }

    private record Who(UUID userId, String token) {}

    private static Who signUp(TestRestTemplate rest, String ip) {
        String phone = "+9196" + RUN + String.format("%04d", (int) (Math.random() * 10000));
        HttpHeaders h = new HttpHeaders();
        h.setContentType(MediaType.APPLICATION_JSON);
        h.set("X-Forwarded-For", ip);
        rest.postForEntity("/api/v1/auth/otp/request", new HttpEntity<>(Map.of("phoneNumber", phone), h), JsonNode.class);
        var resp = rest.postForEntity("/api/v1/auth/otp/verify", new HttpEntity<>(Map.of("phoneNumber", phone, "code", "123456",
                "device", Map.of("name", "Pixel", "platform", "ANDROID", "appVersion", "1.0.0")), h), JsonNode.class);
        assertThat(resp.getStatusCode()).isEqualTo(HttpStatus.OK);
        JsonNode d = resp.getBody().get("data");
        return new Who(UUID.fromString(d.get("userId").asText()), d.get("token").asText());
    }

    @Test
    void aMessageSentThroughOneCopyReachesASocketOnTheOtherCopy() throws Exception {
        one = start("copy-one");
        two = start("copy-two");
        TestRestTemplate viaOne = new TestRestTemplate();
        viaOne.setUriTemplateHandler(new org.springframework.web.util.DefaultUriBuilderFactory("http://localhost:" + port(one)));

        Who sender = signUp(viaOne, "203.0.113." + (RUN % 250 + 1));
        Who receiver = signUp(viaOne, "198.51.100." + (RUN % 250 + 1));

        // The receiver's phone is connected to copy TWO.
        WebSocketStompClient stomp = new WebSocketStompClient(new StandardWebSocketClient());
        stomp.setMessageConverter(new org.springframework.messaging.converter.MappingJackson2MessageConverter());
        stomp.setInboundMessageSizeLimit(256 * 1024);
        stomp.setTaskScheduler(new ConcurrentTaskScheduler());
        StompHeaders connect = new StompHeaders();
        connect.add("Authorization", "Bearer " + receiver.token());
        StompSession session = stomp.connectAsync("ws://localhost:" + port(two) + "/ws", new WebSocketHttpHeaders(), connect,
                new StompSessionHandlerAdapter() {}).get(10, TimeUnit.SECONDS);
        CompletableFuture<String> frame = new CompletableFuture<>();
        session.subscribe(com.exiwave.realtime.StompAuthInterceptor.EVENTS_QUEUE, new StompFrameHandler() {
            @Override public Type getPayloadType(StompHeaders headers) { return JsonNode.class; }
            @Override public void handleFrame(StompHeaders headers, Object payload) {
                String s = String.valueOf(payload);
                if (s.contains("message.new")) frame.complete(s);
            }
        });
        Thread.sleep(1500); // let the subscription and presence (which copy holds the socket) settle

        // The sender's request lands on copy ONE.
        HttpHeaders h = new HttpHeaders();
        h.setContentType(MediaType.APPLICATION_JSON);
        h.setBearerAuth(sender.token());
        var sent = viaOne.postForEntity("/api/v1/messages/direct", new HttpEntity<>(Map.of(
                "recipientUserId", receiver.userId().toString(),
                "clientMessageId", "two-copies-" + RUN,
                "contentType", "text",
                "ciphertext", Base64.getEncoder().encodeToString("hello across copies".getBytes(StandardCharsets.UTF_8))), h), JsonNode.class);
        assertThat(sent.getStatusCode()).isEqualTo(HttpStatus.OK);

        String got = frame.get(10, TimeUnit.SECONDS);
        assertThat(got).contains("message.new");
        session.disconnect();
    }
}
