package com.exiwave.assistant;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class TranslationParseTest {
    private final ObjectMapper mapper = new ObjectMapper();

    @Test
    void json_withDetectedLanguage() {
        var r = AssistantService.parseTranslation("{\"sourceLang\":\"TE\",\"text\":\"Hello\"}", mapper);
        assertThat(r.text()).isEqualTo("Hello");
        assertThat(r.sourceLang()).isEqualTo("te");
    }

    @Test
    void codeFenceAndBadLanguage() {
        var r = AssistantService.parseTranslation("```json\n{\"sourceLang\":\"??\",\"text\":\"Namaste\"}\n```", mapper);
        assertThat(r.text()).isEqualTo("Namaste");
        assertThat(r.sourceLang()).isNull();
    }

    @Test
    void plainTextFallsBackToWholeAnswer() {
        var r = AssistantService.parseTranslation("\"Good morning\"", mapper);
        assertThat(r.text()).isEqualTo("Good morning");
        assertThat(r.sourceLang()).isNull();
    }
}
