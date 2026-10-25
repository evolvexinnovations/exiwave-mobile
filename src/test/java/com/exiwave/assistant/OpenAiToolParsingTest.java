package com.exiwave.assistant;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/** Parsing of native function-calling replies and of the strict-JSON plan fallback. */
class OpenAiToolParsingTest {
    private final ObjectMapper mapper = new ObjectMapper();

    @Test
    void nativeToolCallsWithStringArgumentsAreParsed() throws Exception {
        var msg = mapper.readTree("""
                {"role":"assistant","content":null,"tool_calls":[
                  {"id":"call_1","type":"function","function":{"name":"create_reminder","arguments":"{\\"title\\":\\"Call Ravi\\",\\"when\\":\\"2026-10-26T18:00\\"}"}},
                  {"id":"call_2","type":"function","function":{"name":"save_memory","arguments":{"fact":"likes tea"}}}]}""");
        var reply = OpenAiCompatibleAnswerer.parseNative(msg);
        assertThat(reply.content()).isEmpty();
        assertThat(reply.toolCalls()).hasSize(2);
        assertThat(reply.toolCalls().get(0).id()).isEqualTo("call_1");
        assertThat(reply.toolCalls().get(0).arguments().path("when").asText()).isEqualTo("2026-10-26T18:00");
        assertThat(reply.toolCalls().get(1).arguments().path("fact").asText()).isEqualTo("likes tea");
    }

    @Test
    void nativePlainContentAndEmptyMessage() throws Exception {
        assertThat(OpenAiCompatibleAnswerer.parseNative(mapper.readTree("{\"content\":\"Hi, I'm Exi.\"}")).content()).isEqualTo("Hi, I'm Exi.");
        assertThat(OpenAiCompatibleAnswerer.parseNative(mapper.readTree("{\"content\":\"\"}"))).isNull();
        assertThat(OpenAiCompatibleAnswerer.parseNative(mapper.readTree("{\"tool_calls\":[{\"function\":{\"arguments\":\"not json\"}}]}"))).isNull();
    }

    @Test
    void planModeJsonWithFencesAndBareText() {
        var plan = OpenAiCompatibleAnswerer.parsePlan("```json\n{\"tool_calls\":[{\"name\":\"list_reminders\",\"arguments\":{\"range\":\"today\"}}]}\n```", mapper);
        assertThat(plan.toolCalls()).hasSize(1);
        assertThat(plan.toolCalls().get(0).name()).isEqualTo("list_reminders");
        assertThat(plan.toolCalls().get(0).arguments().path("range").asText()).isEqualTo("today");

        var msg = OpenAiCompatibleAnswerer.parsePlan("{\"message\":\"Done.\"}", mapper);
        assertThat(msg.toolCalls()).isEmpty();
        assertThat(msg.content()).isEqualTo("Done.");

        var bare = OpenAiCompatibleAnswerer.parsePlan("I'm Exi, how can I help?", mapper);
        assertThat(bare.content()).isEqualTo("I'm Exi, how can I help?");
        assertThat(bare.toolCalls()).isEmpty();
    }

    @Test
    void personaNeverNamesAProvider() {
        assertThat(ExiPrompt.PERSONA).contains("I'm Exi").contains("Never mention which AI model");
        assertThat(ExiPrompt.PERSONA.toLowerCase()).doesNotContain("openai").doesNotContain("gpt").doesNotContain("claude").doesNotContain("gemini");
    }
}
