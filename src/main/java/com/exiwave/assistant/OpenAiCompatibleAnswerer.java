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
import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * Answers general questions through any OpenAI-compatible chat-completions endpoint. Only the user's
 * typed question (truncated) is sent — no chat history, contacts, or files — so it stays within the
 * privacy posture documented for @Exi. Credentials come from server config; failures degrade to empty.
 */
public class OpenAiCompatibleAnswerer implements AssistantAnswerer {
    private static final Logger log = LoggerFactory.getLogger(OpenAiCompatibleAnswerer.class);
    private static final String SYSTEM = """
            You are @Exi, the helpful AI assistant built into the ExiWave messaging app.
            Answer the user's question clearly, accurately and concisely — a few sentences unless more is genuinely needed.
            Always reply in the SAME language the user wrote in (for example English, Telugu, Tamil, or Hindi).
            You cannot see the user's private chats, contacts, media or files, and you must never claim or pretend to.
            If the user is actually trying to DO something in the app (call or message a contact, set a reminder,
            add to a shopping list, play music), tell them briefly to phrase it as a direct command and @Exi will do it.
            Do not give unsafe, illegal, or medical/legal/financial instructions you are not qualified to give.""";

    private final RestClient client;
    private final String model;

    public OpenAiCompatibleAnswerer(ExiWaveProperties props, ObjectMapper mapper) {
        var f = new org.springframework.http.client.SimpleClientHttpRequestFactory();
        f.setConnectTimeout(Duration.ofSeconds(3));
        f.setReadTimeout(props.assistant().timeout());
        this.client = RestClient.builder().baseUrl(props.assistant().openai().baseUrl()).requestFactory(f)
                .defaultHeader(HttpHeaders.AUTHORIZATION, "Bearer " + props.assistant().openai().apiKey()).build();
        this.model = props.assistant().openai().model();
    }

    @Override
    public Optional<String> answer(String question) {
        if (question == null || question.isBlank()) return Optional.empty();
        try {
            String q = question.length() > 1000 ? question.substring(0, 1000) : question;
            List<Map<String, String>> messages = List.of(
                    Map.of("role", "system", "content", SYSTEM),
                    Map.of("role", "user", "content", q));
            Map<String, Object> body = Map.of("model", model, "messages", messages, "temperature", 0.3, "max_tokens", 500);
            JsonNode res = client.post().uri("/chat/completions").contentType(MediaType.APPLICATION_JSON).body(body)
                    .retrieve().body(JsonNode.class);
            String content = res == null ? null : res.path("choices").path(0).path("message").path("content").asText(null);
            if (content == null || content.isBlank()) return Optional.empty();
            return Optional.of(content.trim());
        } catch (Exception e) {
            log.warn("exi answer failed ({}); returning no answer", e.getClass().getSimpleName());
            return Optional.empty();
        }
    }
}
