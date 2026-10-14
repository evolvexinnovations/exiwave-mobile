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
        var a = props.assistant();
        if ("openai-compatible".equals(a.provider())) {
            if (a.openai().baseUrl() == null || a.openai().baseUrl().isBlank() || a.openai().apiKey() == null || a.openai().apiKey().isBlank()
                    || a.openai().model() == null || a.openai().model().isBlank()) {
                throw new IllegalStateException("exiwave.assistant.provider=openai-compatible requires base-url, api-key and model");
            }
            return new OpenAiCompatibleIntentParser(props, mapper, rules);
        }
        return rules;
    }
}
