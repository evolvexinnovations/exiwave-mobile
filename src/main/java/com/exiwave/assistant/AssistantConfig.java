package com.exiwave.assistant;

import com.exiwave.common.config.ExiWaveProperties;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
public class AssistantConfig {
    /** Deterministic parser: trivial commands (shopping list, media handoff) and the fallback when no provider is reachable. */
    @Bean
    public IntentParser intentParser() { return new RuleBasedIntentParser(); }

    /** Exi's model: tool orchestration + answers when a provider is configured, otherwise a no-op that returns empty. */
    @Bean
    public AssistantAnswerer assistantAnswerer(ExiWaveProperties props, ObjectMapper mapper,
                                               @org.springframework.beans.factory.annotation.Value("${exiwave.assistant.max-answer-tokens:1800}") int maxAnswerTokens) {
        if (openAiConfigured(props)) return new OpenAiCompatibleAnswerer(props, mapper).withMaxTokens(maxAnswerTokens);
        return new AssistantAnswerer() {
            @Override public java.util.Optional<String> answer(AnswerContext ctx) { return java.util.Optional.empty(); }
            @Override public boolean enabled() { return false; }
        };
    }

    private static boolean openAiConfigured(ExiWaveProperties props) {
        var a = props.assistant();
        if (!"openai-compatible".equals(a.provider())) return false;
        if (a.openai().baseUrl() == null || a.openai().baseUrl().isBlank() || a.openai().apiKey() == null || a.openai().apiKey().isBlank()
                || a.openai().model() == null || a.openai().model().isBlank()) {
            throw new IllegalStateException("exiwave.assistant.provider=openai-compatible requires base-url, api-key and model");
        }
        return true;
    }
}
