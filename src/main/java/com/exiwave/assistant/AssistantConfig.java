package com.exiwave.assistant;

import com.exiwave.common.config.ExiWaveProperties;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
public class AssistantConfig {
    @Bean
    public IntentParser intentParser(ExiWaveProperties props, ObjectMapper mapper) {
        IntentParser rules = new RuleBasedIntentParser();
        if (openAiConfigured(props)) return new OpenAiCompatibleIntentParser(props, mapper, rules);
        return rules;
    }

    /** General question-answering for @Exi — real LLM when configured, otherwise a no-op that returns empty. */
    @Bean
    public AssistantAnswerer assistantAnswerer(ExiWaveProperties props, ObjectMapper mapper) {
        if (openAiConfigured(props)) return new OpenAiCompatibleAnswerer(props, mapper);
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
