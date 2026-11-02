package com.exiwave.assistant;

import com.exiwave.assistant.AssistantAnswerer.Reply;
import com.exiwave.assistant.AssistantTextService.SummarizeRequest;
import com.exiwave.assistant.AssistantTextService.SummaryMessage;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/** "Summarise unread": limits, provider-less 409, the prompt (neutral, requested language) and the transcript. */
class AssistantSummarizeTest {
    private final AuthenticatedUser me = new AuthenticatedUser(UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID());
    private final RateLimiter rateLimiter = mock(RateLimiter.class);
    private Scripted model;
    private AssistantTextService service;

    static class Scripted implements AssistantAnswerer {
        boolean on = true;
        Optional<Reply> reply = Optional.empty();
        RuntimeException fail;
        final List<List<Map<String, Object>>> seen = new ArrayList<>();
        @Override public Optional<String> answer(AnswerContext ctx) { return Optional.empty(); }
        @Override public Optional<Reply> complete(List<Map<String, Object>> messages, List<ToolSpec> tools) {
            seen.add(messages);
            if (fail != null) throw fail;
            return reply;
        }
        @Override public boolean enabled() { return on; }
    }

    @BeforeEach
    void setUp() {
        model = new Scripted();
        service = new AssistantTextService(model, rateLimiter, new ObjectMapper(), new SimpleMeterRegistry());
    }

    private static List<SummaryMessage> msgs(String... texts) {
        List<SummaryMessage> out = new ArrayList<>();
        for (int i = 0; i < texts.length; i++) out.add(new SummaryMessage(i % 2 == 0 ? "Ravi" : "Asha", texts[i], "2026-11-02T09:0" + i + ":00Z"));
        return out;
    }

    @Test
    void summarisesInTheRequestedLanguage_neutrally_andRateLimits() {
        model.reply = Optional.of(new Reply("\"Ravi and Asha agreed to meet at 6.\"", List.of()));
        var r = service.summarize(me, new SummarizeRequest(msgs("Shall we meet at 6?", "Yes, 6 works"), "te"));
        assertThat(r.summary()).isEqualTo("Ravi and Asha agreed to meet at 6.");
        verify(rateLimiter).check(eq("exi:summary:" + me.userId()), eq(20), eq(Duration.ofHours(1)));

        List<Map<String, Object>> sent = model.seen.get(0);
        assertThat(sent).hasSize(2);
        assertThat(sent.get(0)).containsEntry("role", "system");
        String system = (String) sent.get(0).get("content");
        assertThat(system).contains("short, neutral summary").contains("Telugu").contains("te").contains("ONLY the summary");
        assertThat(sent.get(1)).containsEntry("role", "user");
        assertThat((String) sent.get(1).get("content"))
                .isEqualTo("[2026-11-02T09:00:00Z] Ravi: Shall we meet at 6?\n[2026-11-02T09:01:00Z] Asha: Yes, 6 works");
    }

    @Test
    void defaultsToEnglish_andAcceptsAnyBcp47Tag() {
        assertThat(AssistantTextService.summaryLanguage(null)).isEqualTo("en");
        assertThat(AssistantTextService.summaryLanguage("  ")).isEqualTo("en");
        assertThat(AssistantTextService.summaryLanguage(" pt-BR ")).isEqualTo("pt-BR");
        assertThat(AssistantTextService.summaryPrompt("en")).contains("in English (language tag en)");
        assertThat(AssistantTextService.summaryPrompt("pt-BR")).contains("in pt-BR (language tag pt-BR)");
        assertThat(AssistantTextService.summaryPrompt("HI")).contains("in Hindi");
        assertThatThrownBy(() -> AssistantTextService.summaryLanguage("not a language!")).isInstanceOf(ApiException.class)
                .extracting(e -> ((ApiException) e).code()).isEqualTo(ErrorCode.BAD_REQUEST);
    }

    @Test
    void transcriptSkipsMissingTimes_andFlattensLineBreaks() {
        String t = AssistantTextService.summaryTranscript(List.of(new SummaryMessage(" Ravi ", "line one\nline two ", null),
                new SummaryMessage("Asha", "ok", " "), new SummaryMessage("Asha", "", "x")));
        assertThat(t).isEqualTo("Ravi: line one line two\nAsha: ok\n[x] Asha: ");
    }

    @Test
    void withoutProvider_is409_withPlainMessage_andNoRateLimitSpent() {
        model.on = false;
        assertThatThrownBy(() -> service.summarize(me, new SummarizeRequest(msgs("hi"), null)))
                .isInstanceOf(ApiException.class).hasMessage("Summaries aren't available right now.")
                .extracting(e -> ((ApiException) e).code()).isEqualTo(ErrorCode.INVALID_STATE);
        verifyNoInteractions(rateLimiter);
        assertThat(model.seen).isEmpty();
    }

    @Test
    void providerFailureOrEmptyAnswer_is409() {
        model.reply = Optional.of(new Reply("  \"\" ", List.of()));
        assertThatThrownBy(() -> service.summarize(me, new SummarizeRequest(msgs("hi"), "en"))).hasMessage("Summaries aren't available right now.");
        model.reply = Optional.empty();
        assertThatThrownBy(() -> service.summarize(me, new SummarizeRequest(msgs("hi"), "en"))).hasMessage("Summaries aren't available right now.");
        model.fail = new IllegalStateException("boom");
        assertThatThrownBy(() -> service.summarize(me, new SummarizeRequest(msgs("hi"), "en"))).hasMessage("Summaries aren't available right now.");
    }

    @Test
    void totalTextOver20kChars_isRejectedBeforeTheProvider() {
        List<SummaryMessage> big = List.of(new SummaryMessage("A", "x".repeat(10_000), null), new SummaryMessage("B", "y".repeat(10_001), null));
        assertThatThrownBy(() -> service.summarize(me, new SummarizeRequest(big, "en")))
                .extracting(e -> ((ApiException) e).code()).isEqualTo(ErrorCode.BAD_REQUEST);
        assertThat(model.seen).isEmpty();
        // exactly at the limit is fine
        model.reply = Optional.of(new Reply("Long chat.", List.of()));
        List<SummaryMessage> edge = List.of(new SummaryMessage("A", "x".repeat(10_000), null), new SummaryMessage("B", "y".repeat(10_000), null));
        assertThat(service.summarize(me, new SummarizeRequest(edge, "en")).summary()).isEqualTo("Long chat.");
    }

    @Test
    void invalidLanguage_isRejectedBeforeTheProvider() {
        assertThatThrownBy(() -> service.summarize(me, new SummarizeRequest(msgs("hi"), "<script>")))
                .extracting(e -> ((ApiException) e).code()).isEqualTo(ErrorCode.BAD_REQUEST);
        assertThat(model.seen).isEmpty();
    }
}
