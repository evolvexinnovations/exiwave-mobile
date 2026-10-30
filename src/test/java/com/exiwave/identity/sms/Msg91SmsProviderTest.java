package com.exiwave.identity.sms;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.http.HttpClient;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class Msg91SmsProviderTest {
    private final ObjectMapper json = new ObjectMapper();
    private HttpServer server;
    private final AtomicReference<String> body = new AtomicReference<>();
    private final AtomicReference<String> key = new AtomicReference<>();
    private volatile int status = 200;
    private volatile String reply = "{\"message\":\"abc\",\"type\":\"success\"}";

    @BeforeEach
    void start() throws Exception {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/api/v5/flow", ex -> {
            body.set(new String(ex.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            key.set(ex.getRequestHeaders().getFirst("authkey"));
            byte[] out = reply.getBytes(StandardCharsets.UTF_8);
            ex.sendResponseHeaders(status, out.length);
            try (OutputStream os = ex.getResponseBody()) { os.write(out); }
        });
        server.start();
    }

    @AfterEach
    void stop() { server.stop(0); }

    private Msg91SmsProvider provider(String otpVar) {
        return new Msg91SmsProvider(HttpClient.newHttpClient(), json,
                "http://127.0.0.1:" + server.getAddress().getPort() + "/api/v5/flow", "test-key", "tmpl-123", otpVar);
    }

    @Test
    void sendsTemplateIdNumberWithoutPlusAndTheCode() throws Exception {
        assertThat(provider(null).sendOtp("+919876543210", "123456")).isTrue();
        JsonNode b = json.readTree(body.get());
        assertThat(key.get()).isEqualTo("test-key");
        assertThat(b.get("template_id").asText()).isEqualTo("tmpl-123");
        assertThat(b.get("recipients").get(0).get("mobiles").asText()).isEqualTo("919876543210");
        assertThat(b.get("recipients").get(0).get("otp").asText()).isEqualTo("123456");
    }

    @Test
    void customVariableName() throws Exception {
        provider("code").sendOtp("+919876543210", "654321");
        assertThat(json.readTree(body.get()).get("recipients").get(0).get("code").asText()).isEqualTo("654321");
    }

    @Test
    void errorTypeOrHttpErrorOrNoServerIsFalse_neverThrows() {
        reply = "{\"message\":\"template id missing\",\"type\":\"error\"}";
        assertThat(provider(null).sendOtp("+919876543210", "1")).isFalse();
        status = 401; reply = "{\"type\":\"error\"}";
        assertThat(provider(null).sendOtp("+919876543210", "1")).isFalse();
        server.stop(0);
        assertThat(provider(null).sendOtp("+919876543210", "1")).isFalse();
    }

    @Test
    void refusesToStartWithoutKeyOrTemplate() {
        assertThatThrownBy(() -> new Msg91SmsProvider(HttpClient.newHttpClient(), json, null, "", "t", null)).isInstanceOf(IllegalStateException.class);
        assertThatThrownBy(() -> new Msg91SmsProvider(HttpClient.newHttpClient(), json, null, "k", " ", null)).isInstanceOf(IllegalStateException.class);
    }
}
