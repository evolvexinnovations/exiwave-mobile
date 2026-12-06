package com.exiwave.assistant;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;

/** 6 Dec (owner): Anthropic has no credit → Exi must answer through the backup (OpenAI). */
class FallbackAnswererTest {

    /** A clock the test moves by hand. */
    static final class MovableClock extends Clock {
        Instant now = Instant.parse("2026-12-06T08:00:00Z");
        @Override public java.time.ZoneId getZone() { return ZoneOffset.UTC; }
        @Override public Clock withZone(java.time.ZoneId z) { return this; }
        @Override public Instant instant() { return now; }
    }

    /** Scripted answerer: answers with {@code reply} or fails (empty) while {@code down}. */
    static final class Fake implements AssistantAnswerer {
        final String name; boolean down; final AtomicInteger calls = new AtomicInteger();
        Fake(String name, boolean down) { this.name = name; this.down = down; }
        @Override public Optional<String> answer(AnswerContext ctx) { calls.incrementAndGet(); return down ? Optional.empty() : Optional.of(name + ":" + ctx.question()); }
        @Override public Optional<Reply> complete(List<Map<String, Object>> m, List<ToolSpec> t) { calls.incrementAndGet(); return down ? Optional.empty() : Optional.of(new Reply(name, List.of())); }
        @Override public Optional<String> draft(List<Map<String, Object>> m, int n) { calls.incrementAndGet(); return down ? Optional.empty() : Optional.of(name + "-draft"); }
        @Override public Status status() { return new Status(true, name, null, down ? Instant.EPOCH : null, down ? "HTTP 400 credit balance too low" : null); }
    }

    @Test
    void mainWorking_backupNeverCalled() {
        Fake main = new Fake("claude", false), backup = new Fake("gpt", false);
        var f = new FallbackAnswerer(main, backup, "gpt", new MovableClock());
        assertThat(f.answer("capital of India?")).contains("claude:capital of India?");
        assertThat(f.complete(List.of(Map.of("role", "user", "content", "hi")), List.of())).get().extracting(AssistantAnswerer.Reply::content).isEqualTo("claude");
        assertThat(f.draft(List.of(Map.of("role", "user", "content", "x")), 500)).contains("claude-draft");
        assertThat(backup.calls.get()).isZero();
        assertThat(f.usingBackup()).isFalse();
    }

    @Test
    void mainOutOfCredit_backupAnswers_thenMainSkippedForFiveMinutes_thenTriedAgain() {
        MovableClock clock = new MovableClock();
        Fake main = new Fake("claude", true), backup = new Fake("gpt", false);
        var f = new FallbackAnswerer(main, backup, "gpt", clock);

        assertThat(f.answer("q1")).contains("gpt:q1");
        assertThat(main.calls.get()).isEqualTo(1);
        assertThat(f.usingBackup()).isTrue();
        assertThat(f.status().model()).isEqualTo("gpt (backup — claude is failing)");
        assertThat(f.status().lastError()).contains("credit");

        // within 5 minutes: straight to the backup (no waiting on a provider that just failed), tools and drafts too
        clock.now = clock.now.plus(Duration.ofMinutes(4));
        assertThat(f.complete(List.of(Map.of("role", "user", "content", "hi")), List.of())).get().extracting(AssistantAnswerer.Reply::content).isEqualTo("gpt");
        assertThat(f.draft(List.of(Map.of("role", "user", "content", "x")), 500)).contains("gpt-draft");
        assertThat(main.calls.get()).isEqualTo(1);

        // credit topped up; after the cool-down the main provider is used again, no restart needed
        main.down = false;
        clock.now = clock.now.plus(Duration.ofMinutes(2));
        assertThat(f.answer("q2")).contains("claude:q2");
        assertThat(f.usingBackup()).isFalse();
        assertThat(f.status().model()).isEqualTo("claude");
    }

    @Test
    void bothDown_empty_soExiSaysItCouldNotReachItsBrain() {
        var f = new FallbackAnswerer(new Fake("claude", true), new Fake("gpt", true), "gpt", new MovableClock());
        assertThat(f.answer("q")).isEmpty();
        assertThat(f.complete(List.of(Map.of("role", "user", "content", "q")), List.of())).isEmpty();
    }

    @Test
    void backupSettingsMustBeComplete() {
        assertThat(AssistantConfig.backupConfigured("", "", "")).isFalse();
        assertThat(AssistantConfig.backupConfigured(null, null, null)).isFalse();
        assertThat(AssistantConfig.backupConfigured("https://api.openai.com/v1", "k", "m")).isTrue();
        // key not stored yet: no backup, but the server still starts (no exception)
        assertThat(AssistantConfig.backupConfigured("https://api.openai.com/v1", "", "m")).isFalse();
        assertThat(AssistantConfig.backupConfigured("", "k", "m")).isFalse();
    }

    @Test
    void openAiGetsMaxCompletionTokens_othersKeepMaxTokens() {
        assertThat(OpenAiCompatibleAnswerer.tokensKeyFor("https://api.openai.com/v1")).isEqualTo("max_completion_tokens");
        assertThat(OpenAiCompatibleAnswerer.tokensKeyFor("https://API.OpenAI.com/v1/")).isEqualTo("max_completion_tokens");
        assertThat(OpenAiCompatibleAnswerer.tokensKeyFor("https://api.anthropic.com/v1")).isEqualTo("max_tokens");
        assertThat(OpenAiCompatibleAnswerer.tokensKeyFor("https://api.together.xyz/v1")).isEqualTo("max_tokens");
        assertThat(OpenAiCompatibleAnswerer.tokensKeyFor("https://api.openai.com.evil.example/v1")).isEqualTo("max_tokens");
        assertThat(OpenAiCompatibleAnswerer.tokensKeyFor(null)).isEqualTo("max_tokens");
    }

    // ---------------------------------------------------------------- real HTTP: Anthropic-style refusal → backup answers

    private final List<HttpServer> servers = new ArrayList<>();
    @AfterEach void stop() { servers.forEach(s -> s.stop(0)); }

    private String serve(int status, String body, List<String> seenBodies) throws Exception {
        HttpServer s = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        s.createContext("/v1/chat/completions", ex -> {
            seenBodies.add(new String(ex.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            byte[] out = body.getBytes(StandardCharsets.UTF_8);
            ex.getResponseHeaders().add("Content-Type", "application/json");
            ex.sendResponseHeaders(status, out.length);
            ex.getResponseBody().write(out);
            ex.close();
        });
        s.start();
        servers.add(s);
        return "http://127.0.0.1:" + s.getAddress().getPort() + "/v1";
    }

    @Test
    void anthropicNoCredit_overHttp_backupAnswers() throws Exception {
        ObjectMapper mapper = new ObjectMapper();
        List<String> mainSeen = new ArrayList<>(), backupSeen = new ArrayList<>();
        String mainUrl = serve(400, "{\"type\":\"error\",\"error\":{\"type\":\"invalid_request_error\",\"message\":\"Your credit balance is too low to access the Anthropic API.\"}}", mainSeen);
        String backupUrl = serve(200, "{\"choices\":[{\"message\":{\"role\":\"assistant\",\"content\":\"New Delhi.\"}}]}", backupSeen);
        var main = new OpenAiCompatibleAnswerer(mainUrl, "anthropic-key", "claude-haiku-5-5", Duration.ofSeconds(5), mapper);
        var backup = new OpenAiCompatibleAnswerer(backupUrl, "openai-key", "gpt-test", Duration.ofSeconds(5), mapper);
        var f = new FallbackAnswerer(main, backup, "gpt-test", Clock.systemUTC());

        assertThat(f.answer("What is the capital of India?")).contains("New Delhi.");
        assertThat(mainSeen).hasSize(1);
        assertThat(backupSeen).hasSize(1);
        assertThat(backupSeen.get(0)).contains("\"model\":\"gpt-test\"").contains("What is the capital of India?");
        assertThat(main.status().lastError()).contains("HTTP 400").contains("credit balance is too low");
        // the next question goes straight to the backup
        assertThat(f.answer("And of Telangana?")).contains("New Delhi.");
        assertThat(mainSeen).hasSize(1);
        assertThat(backupSeen).hasSize(2);
    }
}
