package com.exiwave.assistant;

import com.exiwave.common.config.ExiWaveProperties;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.web.client.RestClient;

import java.util.*;

/**
 * Adapter for any OpenAI-compatible chat-completions endpoint (OpenAI, Azure OpenAI, Bedrock proxy,
 * local models). The model is asked for a strict JSON object naming one of the closed intent types;
 * anything else degrades to the rule parser. Its output is never used as authorization evidence.
 * Memory entries are the user's own only. Disabled unless base-url, api-key and model are configured.
 */
public class OpenAiCompatibleIntentParser implements IntentParser {
    private static final Logger log = LoggerFactory.getLogger(OpenAiCompatibleIntentParser.class);
    private static final String SYSTEM = """
            You classify a user's request to a messaging-app assistant. Respond ONLY with JSON:
            {"type": one of CALL_CONTACT|ADD_SHOPPING_ITEM|CREATE_REMINDER|SEARCH_YOUTUBE|SEARCH_SPOTIFY|REMEMBER|UNSUPPORTED,
             "slots": {object of strings}, "confidence": 0..1}
            Slots: CALL_CONTACT{who,media(AUDIO|VIDEO)}, ADD_SHOPPING_ITEM{item,list?}, CREATE_REMINDER{task,when},
            SEARCH_YOUTUBE{query}, SEARCH_SPOTIFY{query}, REMEMBER{fact}. Never invent other types.
            Questions, chit-chat, and anything about the user's chats, groups, unread messages, summaries or
            translations of conversations are UNSUPPORTED (they are answered by a different component).""";

    private final RestClient client;
    private final String model;
    private final ObjectMapper mapper;
    private final IntentParser fallback;

    public OpenAiCompatibleIntentParser(ExiWaveProperties props, ObjectMapper mapper, IntentParser fallback) {
        var f = new org.springframework.http.client.SimpleClientHttpRequestFactory();
        f.setConnectTimeout(java.time.Duration.ofSeconds(3));
        f.setReadTimeout(props.assistant().timeout());
        this.client = OpenAiCompatibleAnswerer.withAttribution(RestClient.builder(), props.assistant().openai().baseUrl())
                .baseUrl(props.assistant().openai().baseUrl()).requestFactory(f)
                .defaultHeader(HttpHeaders.AUTHORIZATION, "Bearer " + props.assistant().openai().apiKey()).build();
        this.model = props.assistant().openai().model();
        this.mapper = mapper;
        this.fallback = fallback;
    }

    @Override
    public Intent parse(String text, List<String> memory) {
        try {
            List<Map<String, String>> messages = new ArrayList<>();
            messages.add(Map.of("role", "system", "content", SYSTEM + (memory.isEmpty() ? "" : "\nUser's saved notes: " + String.join("; ", memory))));
            messages.add(Map.of("role", "user", "content", text.length() > 500 ? text.substring(0, 500) : text));
            Map<String, Object> body = Map.of("model", model, "messages", messages, "temperature", 0,
                    "response_format", Map.of("type", "json_object"), "max_tokens", 200);
            JsonNode res = client.post().uri("/chat/completions").contentType(MediaType.APPLICATION_JSON).body(body).retrieve().body(JsonNode.class);
            String content = res == null ? null : res.path("choices").path(0).path("message").path("content").asText(null);
            if (content == null) return fallback.parse(text, memory);
            JsonNode j = mapper.readTree(content);
            Intent.Type type;
            try { type = Intent.Type.valueOf(j.path("type").asText("UNSUPPORTED")); } catch (IllegalArgumentException e) { type = Intent.Type.UNSUPPORTED; }
            Map<String, String> slots = new LinkedHashMap<>();
            j.path("slots").fields().forEachRemaining(e -> { if (e.getValue().isTextual() && e.getValue().asText().length() <= 200) slots.put(e.getKey(), e.getValue().asText()); });
            double conf = j.path("confidence").asDouble(0.5);
            if (type == Intent.Type.UNSUPPORTED || conf < 0.5) {
                Intent r = fallback.parse(text, memory);
                return r.type() == Intent.Type.UNSUPPORTED ? new Intent(type, slots, conf) : r;
            }
            return new Intent(type, slots, conf);
        } catch (Exception e) {
            log.warn("ai provider failed ({}); using rules", e.getClass().getSimpleName());
            return fallback.parse(text, memory);
        }
    }

    @Override
    public String name() { return "openai-compatible"; }
}
