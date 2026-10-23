package com.exiwave.assistant;

import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

class OpenAiCompatibleAnswererTest {
    @Test
    void promptCarriesLanguageMemoryAndBoundedHistory() {
        List<AssistantAnswerer.Turn> history = new java.util.ArrayList<>();
        for (int i = 0; i < 14; i++) history.add(new AssistantAnswerer.Turn(i % 2 == 0 ? "user" : "assistant", "turn " + i));
        var ctx = new AssistantAnswerer.AnswerContext("నా పేరు ఏమిటి?", "te", List.of("User's name is Gowthami", "Likes filter coffee"), history);
        List<Map<String, String>> msgs = OpenAiCompatibleAnswerer.buildMessages(ctx);

        assertThat(msgs.get(0).get("role")).isEqualTo("system");
        assertThat(msgs.get(0).get("content")).contains("Telugu").contains("User's name is Gowthami").contains("Likes filter coffee");
        // 1 system + 10 most recent history turns + the question
        assertThat(msgs).hasSize(12);
        assertThat(msgs.get(1).get("content")).isEqualTo("turn 4");
        assertThat(msgs.get(msgs.size() - 1)).containsEntry("role", "user").containsEntry("content", "నా పేరు ఏమిటి?");
    }

    @Test
    void unknownLanguageFallsBackToFollowTheUser() {
        assertThat(OpenAiCompatibleAnswerer.languageRule(null)).contains("SAME language");
        assertThat(OpenAiCompatibleAnswerer.languageRule("fr")).contains("SAME language");
        assertThat(OpenAiCompatibleAnswerer.languageRule("hi")).contains("Hindi");
    }

    @Test
    void emptyContextStillProducesSystemAndQuestion() {
        List<Map<String, String>> msgs = OpenAiCompatibleAnswerer.buildMessages(AssistantAnswerer.AnswerContext.of("hello"));
        assertThat(msgs).hasSize(2);
        assertThat(msgs.get(0).get("content")).doesNotContain("Things the user asked you to remember");
    }
}
