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
        // 18 Dec: Exi talks the way the user talks (Tanglish / Hinglish, friendly words) in every language setting.
        assertThat(OpenAiCompatibleAnswerer.languageRule("te")).contains("mawa").contains("English letters");
        assertThat(OpenAiCompatibleAnswerer.languageRule(null)).contains("Talk the way the user talks");
    }

    @Test
    void emptyContextStillProducesSystemAndQuestion() {
        List<Map<String, String>> msgs = OpenAiCompatibleAnswerer.buildMessages(AssistantAnswerer.AnswerContext.of("hello"));
        assertThat(msgs).hasSize(2);
        assertThat(msgs.get(0).get("content")).doesNotContain("Things the user asked you to remember");
    }

    @Test
    void chatSnapshotIsAppendedToSystemAndTruncated() {
        String snap = "## Priya (chat, 2 unread)\n[Priya 10:02] are we meeting at 6?\n[me 10:05] yes";
        var ctx = new AssistantAnswerer.AnswerContext("what did Priya ask?", "en", List.of(), List.of(), snap);
        List<Map<String, String>> msgs = OpenAiCompatibleAnswerer.buildMessages(ctx);
        assertThat(msgs).hasSize(2);
        assertThat(msgs.get(0).get("content")).contains("CHAT SNAPSHOT (from").contains("are we meeting at 6?");

        String huge = "x".repeat(OpenAiCompatibleAnswerer.MAX_CHATS + 5000);
        var big = OpenAiCompatibleAnswerer.buildMessages(new AssistantAnswerer.AnswerContext("q", null, List.of(), List.of(), huge));
        assertThat(big.get(0).get("content").length()).isLessThan(OpenAiCompatibleAnswerer.MAX_CHATS + 3000);
    }

    @Test
    void noSnapshotMeansNoSnapshotSection() {
        List<Map<String, String>> msgs = OpenAiCompatibleAnswerer.buildMessages(AssistantAnswerer.AnswerContext.of("hello"));
        assertThat(msgs.get(0).get("content")).doesNotContain("CHAT SNAPSHOT (from");
    }
}
