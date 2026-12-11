package com.exiwave.assistant;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;

/** 11 Dec (owner): fix search, route hard questions to a bigger model, answer fully. */
class ExiRoutingAndSerperTest {
    @Test
    void whatCountsAsHard() {
        for (String easy : List.of("hi", "call mom", "gold rate today in Vijayawada", "remind me at 6 pm to call Ravi", "play arijit songs", "what's the weather in Hyderabad"))
            assertThat(QuestionRouter.isHard(easy)).as(easy).isFalse();
        for (String hard : List.of("explain how UPI payments work between two banks", "write a leave letter to my manager for 3 days",
                "what is the difference between a mutual fund and an FD", "solve 3x + 7 = 22 and show the working",
                "plan a 3 day itinerary for Goa with kids", "fix this python code it throws an error",
                "is it better to buy or rent? what about in Hyderabad?", "x".repeat(260)))
            assertThat(QuestionRouter.isHard(hard)).as(hard).isTrue();
    }

    @Test
    void lastUserTextSkipsToolRounds() {
        List<Map<String, Object>> m = new ArrayList<>(List.of(Map.of("role", "system", "content", "x"), Map.of("role", "user", "content", "explain inflation simply"),
                Map.of("role", "assistant", "content", "")));
        assertThat(QuestionRouter.lastUserText(m)).isEqualTo("explain inflation simply");
        m.add(Map.of("role", "user", "content", List.of(Map.of("type", "text", "text", "what's in this photo"), Map.of("type", "image_url"))));
        assertThat(QuestionRouter.lastUserText(m)).isEqualTo("what's in this photo");
    }

    static class Fake implements AssistantAnswerer {
        final String name; final boolean works; final List<String> calls = new ArrayList<>();
        Fake(String name, boolean works) { this.name = name; this.works = works; }
        @Override public Optional<String> answer(AnswerContext ctx) { calls.add(ctx.question()); return works ? Optional.of(name) : Optional.empty(); }
        @Override public boolean enabled() { return true; }
    }

    @Test
    void routingSendsHardToBigAndFallsBackWhenBigFails() {
        Fake usual = new Fake("usual", true), big = new Fake("big", true);
        RoutingAnswerer r = new RoutingAnswerer(usual, big, null);
        assertThat(r.answer(AssistantAnswerer.AnswerContext.of("gold rate today"))).contains("usual");
        assertThat(r.answer(AssistantAnswerer.AnswerContext.of("explain how compound interest works with an example"))).contains("big");
        Fake down = new Fake("big", false);
        assertThat(new RoutingAnswerer(usual, down, null).answer(AssistantAnswerer.AnswerContext.of("write an essay on monsoon in India"))).contains("usual");
        assertThat(down.calls).hasSize(1);
    }

    @Test
    void serperAnswerBoxAndResults() throws Exception {
        var j = new ObjectMapper().readTree("""
                {"answerBox":{"answer":"₹7,215 per gram (22K)"},"organic":[{"title":"Gold rate Vijayawada","link":"https://x.in/g","snippet":"Today 22K ₹7,215"}]}""");
        Map<String, Object> r = WebLookup.serperResult("gold rate vijayawada", j);
        assertThat(r.get("ok")).isEqualTo(true);
        assertThat(r.get("answer")).isEqualTo("₹7,215 per gram (22K)");
        assertThat((List<?>) r.get("results")).hasSize(1);
        var kg = new ObjectMapper().readTree("{\"knowledgeGraph\":{\"title\":\"ISRO\",\"description\":\"India's space agency\"},\"organic\":[]}");
        assertThat(WebLookup.serperResult("isro", kg).get("answer")).isEqualTo("ISRO: India's space agency");
        assertThat(new WebLookup("", "", "", "serper-key", new ObjectMapper()).searchConfigured()).isTrue();
    }

    @Test
    void promptSearchesForLiveFactsAndAnswersFully() {
        assertThat(ExiPrompt.PERSONA).contains("call web_search first").contains("never cut short").doesNotContain("can't browse the internet");
    }
}
