package com.exiwave.assistant.images;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Base64;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;

/** The images API call against a local fake provider: request shape, b64 answers, provider errors. */
class OpenAiCompatibleImageProviderTest {
    HttpServer server;
    final AtomicReference<String> body = new AtomicReference<>();
    final AtomicReference<String> auth = new AtomicReference<>();

    String start(int status, String answer) throws Exception {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/v1/images/generations", ex -> {
            body.set(new String(ex.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            auth.set(ex.getRequestHeaders().getFirst("Authorization"));
            byte[] out = answer.getBytes(StandardCharsets.UTF_8);
            ex.getResponseHeaders().add("Content-Type", "application/json");
            ex.sendResponseHeaders(status, out.length);
            ex.getResponseBody().write(out);
            ex.close();
        });
        server.start();
        return "http://127.0.0.1:" + server.getAddress().getPort() + "/v1";
    }

    @AfterEach void stop() { if (server != null) server.stop(0); }

    @Test void sendsModelPromptSizeAndExtrasAndReadsB64() throws Exception {
        String png = Base64.getEncoder().encodeToString(ExiImagesTest.PNG);
        String base = start(200, "{\"data\":[{\"b64_json\":\"" + png + "\"}]}");
        var p = new OpenAiCompatibleImageProvider(base, "k-123", "black-forest-labs/FLUX.1-schnell", "512x512", "{\"steps\":4}", Duration.ofSeconds(5), new ObjectMapper());
        var img = p.generate("a cat on the moon");
        assertThat(img).isPresent();
        assertThat(img.get().mime()).isEqualTo("image/png");
        assertThat(auth.get()).isEqualTo("Bearer k-123");
        assertThat(body.get()).contains("\"model\":\"black-forest-labs/FLUX.1-schnell\"").contains("\"prompt\":\"a cat on the moon\"")
                .contains("\"size\":\"512x512\"").contains("\"steps\":4").contains("\"n\":1");
    }

    @Test void providerErrorOrNonImageGivesNothing() throws Exception {
        String base = start(400, "{\"error\":{\"message\":\"blocked by safety system\"}}");
        assertThat(new OpenAiCompatibleImageProvider(base, "k", "m", "", "", Duration.ofSeconds(5), new ObjectMapper()).generate("x")).isEmpty();
        stop();
        String notImage = Base64.getEncoder().encodeToString("<html>".getBytes());
        base = start(200, "{\"data\":[{\"b64_json\":\"" + notImage + "\"}]}");
        assertThat(new OpenAiCompatibleImageProvider(base, "k", "m", "", "", Duration.ofSeconds(5), new ObjectMapper()).generate("x")).isEmpty();
    }
}
