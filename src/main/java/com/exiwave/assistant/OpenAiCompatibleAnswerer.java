package com.exiwave.assistant;

import com.exiwave.common.config.ExiWaveProperties;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.web.client.RestClient;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * Answers general questions through any OpenAI-compatible chat-completions endpoint. Sent: the question,
 * the user's own Exi turns, their Memory facts, and — only when the app includes one — a chat snapshot
 * the phone built for this question (see {@link AssistantAnswerer}). Credentials come from server
 * config; failures degrade to empty.
 */
public class OpenAiCompatibleAnswerer implements AssistantAnswerer {
    private static final Logger log = LoggerFactory.getLogger(OpenAiCompatibleAnswerer.class);
    static final String SYSTEM = """
            You are @Exi, the helpful AI assistant built into the ExiWave messaging app (made in India).
            Answer clearly, accurately and concisely — a few sentences unless more is genuinely needed.
            You remember this conversation (the previous turns are provided) and the facts the user asked you to remember.
            Chats on ExiWave are end-to-end encrypted. When the app shares a CHAT SNAPSHOT below, it was decrypted on the user's own
            phone for this question: use it to summarise, find, recall, translate or answer about their chats and group chats
            (who said what, when, what's unread, what was decided, what someone asked for). Quote names and times from it accurately.
            Without a snapshot you cannot see their chats, contacts, media or files — say so briefly and never invent messages.
            If the user is trying to DO something in the app (call or message a contact, set a reminder, add to a shopping list,
            play a song or video), tell them briefly to phrase it as a direct command and @Exi will do it.
            Do not give unsafe, illegal, or medical/legal/financial instructions you are not qualified to give.""";

    static final int MAX_HISTORY = 10;
    static final int MAX_MEMORY = 20;
    static final int MAX_CHATS = 12_000;

    /** Language rule: follow the user's text; the app language is the default when the text is ambiguous (numbers, names). */
    static String languageRule(String language) {
        String name = switch (language == null ? "" : language.toLowerCase()) {
            case "te" -> "Telugu"; case "ta" -> "Tamil"; case "hi" -> "Hindi"; case "en" -> "English"; default -> null;
        };
        if (name == null) return "Reply in the SAME language the user wrote in (English, Telugu, Tamil, Hindi or any other).";
        return "The user's app language is " + name + ". Reply in the language the user wrote in; if their message doesn't make the language clear, reply in " + name + ". Use natural, everyday " + name + " (not overly formal).";
    }

    /** Builds the chat-completions message list from the context. Package-private for tests. */
    static List<Map<String, String>> buildMessages(AnswerContext ctx) {
        List<Map<String, String>> messages = new ArrayList<>();
        StringBuilder system = new StringBuilder(SYSTEM).append('\n').append(languageRule(ctx.language()));
        List<String> memory = ctx.memory() == null ? List.of() : ctx.memory();
        if (!memory.isEmpty()) {
            system.append("\n\nThings the user asked you to remember (use them when relevant, never invent more):");
            memory.stream().limit(MAX_MEMORY).forEach(m -> system.append("\n- ").append(m.length() > 300 ? m.substring(0, 300) : m));
        }
        if (ctx.chats() != null && !ctx.chats().isBlank()) {
            String c = ctx.chats().length() > MAX_CHATS ? ctx.chats().substring(0, MAX_CHATS) : ctx.chats();
            system.append("\n\nCHAT SNAPSHOT (from the user's phone, most recent last; [me] = the user):\n").append(c);
        }
        messages.add(Map.of("role", "system", "content", system.toString()));
        List<Turn> history = ctx.history() == null ? List.of() : ctx.history();
        int from = Math.max(0, history.size() - MAX_HISTORY);
        for (Turn t : history.subList(from, history.size())) {
            if (t == null || t.content() == null || t.content().isBlank()) continue;
            String role = "assistant".equals(t.role()) ? "assistant" : "user";
            String c = t.content().length() > 1000 ? t.content().substring(0, 1000) : t.content();
            messages.add(Map.of("role", role, "content", c));
        }
        String q = ctx.question().length() > 1000 ? ctx.question().substring(0, 1000) : ctx.question();
        messages.add(Map.of("role", "user", "content", q));
        return messages;
    }

    private final RestClient client;
    private final String model;
    private volatile java.time.Instant lastOkAt, lastErrorAt;
    private volatile String lastError;

    @Override public Status status() { return new Status(true, model, lastOkAt, lastErrorAt, lastError); }

    public OpenAiCompatibleAnswerer(ExiWaveProperties props, ObjectMapper mapper) {
        var f = new org.springframework.http.client.SimpleClientHttpRequestFactory();
        f.setConnectTimeout(Duration.ofSeconds(3));
        f.setReadTimeout(props.assistant().timeout());
        this.client = RestClient.builder().baseUrl(props.assistant().openai().baseUrl()).requestFactory(f)
                .defaultHeader(HttpHeaders.AUTHORIZATION, "Bearer " + props.assistant().openai().apiKey()).build();
        this.model = props.assistant().openai().model();
    }

    @Override
    public Optional<String> answer(AnswerContext ctx) {
        if (ctx == null || ctx.question() == null || ctx.question().isBlank()) return Optional.empty();
        try {
            List<Map<String, String>> messages = buildMessages(ctx);
            Map<String, Object> body = Map.of("model", model, "messages", messages, "temperature", 0.4, "max_tokens", 900);
            JsonNode res = client.post().uri("/chat/completions").contentType(MediaType.APPLICATION_JSON).body(body)
                    .retrieve().body(JsonNode.class);
            String content = res == null ? null : res.path("choices").path(0).path("message").path("content").asText(null);
            if (content == null || content.isBlank()) { note("empty answer from provider"); return Optional.empty(); }
            lastOkAt = java.time.Instant.now();
            return Optional.of(content.trim());
        } catch (org.springframework.web.client.RestClientResponseException e) {
            // 401 = bad/missing key, 404 = wrong model name or base URL, 429 = quota. Body is the provider's explanation.
            String body = e.getResponseBodyAsString();
            String why = "HTTP " + e.getStatusCode().value() + " from provider (model " + model + "): " + (body.length() > 300 ? body.substring(0, 300) : body);
            log.warn("exi answer failed: {}", why);
            note(why);
            return Optional.empty();
        } catch (Exception e) {
            String why = e.getClass().getSimpleName() + ": " + e.getMessage();
            log.warn("exi answer failed ({}); returning no answer", why);
            note(why);
            return Optional.empty();
        }
    }

    private void note(String why) { lastError = why; lastErrorAt = java.time.Instant.now(); }
}
