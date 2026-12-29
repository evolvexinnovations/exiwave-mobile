package com.exiwave.notifications.push;

import com.exiwave.common.config.ExiWaveProperties;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.Test;
import org.mockito.Answers;

import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** 28 Dec (owner: push notifications not working properly on the phone): receipts are fetched, and every visible push is high priority. */
class PushReceipts1228Test {
    @Test
    void receiptsUrlIsNextToTheSendUrl() {
        assertThat(ExpoPushProvider.receiptsUrl("https://exp.host/--/api/v2/push/send")).isEqualTo("https://exp.host/--/api/v2/push/getReceipts");
    }

    @Test
    void receiptsAreFetchedAndParsed() throws Exception {
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        List<String> paths = new ArrayList<>();
        List<String> bodies = new ArrayList<>();
        server.createContext("/", ex -> {
            paths.add(ex.getRequestURI().getPath());
            bodies.add(new String(ex.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            byte[] out = ("{\"data\":{\"t1\":{\"status\":\"ok\"},\"t2\":{\"status\":\"error\",\"message\":\"gone\",\"details\":{\"error\":\"DeviceNotRegistered\"}},"
                    + "\"t3\":{\"status\":\"error\",\"message\":\"bad creds\",\"details\":{\"error\":\"InvalidCredentials\"}}}}").getBytes(StandardCharsets.UTF_8);
            ex.getResponseHeaders().add("Content-Type", "application/json");
            ex.sendResponseHeaders(200, out.length);
            ex.getResponseBody().write(out);
            ex.close();
        });
        server.start();
        try {
            ExiWaveProperties props = mock(ExiWaveProperties.class, Answers.RETURNS_DEEP_STUBS);
            when(props.push().expo().url()).thenReturn("http://127.0.0.1:" + server.getAddress().getPort() + "/--/api/v2/push/send");
            when(props.push().expo().accessToken()).thenReturn(null);
            Map<String, PushProvider.Receipt> r = new ExpoPushProvider(props).receipts(List.of("t1", "t2", "t3", "t4"));
            assertThat(paths).containsExactly("/--/api/v2/push/getReceipts");
            assertThat(new ObjectMapper().readTree(bodies.get(0)).get("ids")).hasSize(4);
            assertThat(r).containsEntry("t1", new PushProvider.Receipt("ok", null))
                    .containsEntry("t2", new PushProvider.Receipt("error", "DeviceNotRegistered"))
                    .containsEntry("t3", new PushProvider.Receipt("error", "InvalidCredentials"))
                    .doesNotContainKey("t4"); // not ready yet
        } finally {
            server.stop(0);
        }
    }

    @Test
    void activityPushesAreHighPriority() throws Exception {
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        List<String> bodies = new ArrayList<>();
        server.createContext("/", ex -> {
            bodies.add(new String(ex.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            byte[] out = "{\"data\":[{\"status\":\"ok\",\"id\":\"x\"},{\"status\":\"ok\",\"id\":\"y\"}]}".getBytes(StandardCharsets.UTF_8);
            ex.getResponseHeaders().add("Content-Type", "application/json");
            ex.sendResponseHeaders(200, out.length);
            ex.getResponseBody().write(out);
            ex.close();
        });
        server.start();
        try {
            ExiWaveProperties props = mock(ExiWaveProperties.class, Answers.RETURNS_DEEP_STUBS);
            when(props.push().expo().url()).thenReturn("http://127.0.0.1:" + server.getAddress().getPort() + "/push/send");
            when(props.push().expo().accessToken()).thenReturn(null);
            new ExpoPushProvider(props).send(List.of(new PushProvider.PushMessage("o1", "tok", "group.added", Map.of("groupName", "Frnds"), false)));
            var msg = new ObjectMapper().readTree(bodies.get(0)).get(0);
            assertThat(msg.get("priority").asText()).isEqualTo("high");
            assertThat(msg.get("title").asText()).isEqualTo("Added to Frnds");
        } finally {
            server.stop(0);
        }
    }
}
