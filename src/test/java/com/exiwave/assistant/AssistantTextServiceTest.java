package com.exiwave.assistant;

import com.exiwave.assistant.AssistantAnswerer.Reply;
import com.exiwave.assistant.AssistantTextService.*;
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
import static org.mockito.Mockito.*;

/** Translate and writing help with a scripted provider: gates, rate limits, prompts, answer clean-up and metrics. */
class AssistantTextServiceTest {
    private final AuthenticatedUser me = new AuthenticatedUser(UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID());
    private final RateLimiter rateLimiter = mock(RateLimiter.class);
    private final SimpleMeterRegistry metrics = new SimpleMeterRegistry();
    private final ObjectMapper mapper = new ObjectMapper();
    private AssistantSummarizeTest.Scripted model;
    private AssistantTextService service;

    @BeforeEach
    void setUp() {
        model = new AssistantSummarizeTest.Scripted();
        service = new AssistantTextService(model, rateLimiter, mapper, metrics);
    }

    private void answer(String s) { model.reply = Optional.of(new Reply(s, List.of())); }
    private String system() { return (String) model.seen.get(model.seen.size() - 1).get(0).get("content"); }
    private String user() { return (String) model.seen.get(model.seen.size() - 1).get(1).get("content"); }
    private static ErrorCode code(Throwable t) { return ((ApiException) t).code(); }

    // ------------------------------------------------------------------ translate

    @Test
    void translate_promptsByLanguageName_parsesJson_countsAndRateLimits() {
        answer("{\"sourceLang\":\"EN\",\"text\":\"నమస్కారం\"}");
        var r = service.translate(me, new TranslateRequest("Hello", " te ", null, null));
        assertThat(r.text()).isEqualTo("నమస్కారం");
        assertThat(r.sourceLang()).isEqualTo("en");
        assertThat(system()).contains("into Telugu (language tag te)").contains("already in Telugu").contains("JSON");
        assertThat(user()).isEqualTo("Hello");
        verify(rateLimiter).check("exi:msgtr:" + me.userId(), 60, Duration.ofHours(1));
        assertThat(metrics.counter("exiwave.assistant.translate").count()).isEqualTo(1.0);
    }

    @Test
    void translate_targetResolution_prefersTargetLang_thenTheOldAlias() {
        assertThat(new TranslateRequest("x", "hi", "ta", null).target()).isEqualTo("hi");
        assertThat(new TranslateRequest("x", "  ", " ta ", null).target()).isEqualTo("ta");
        assertThat(new TranslateRequest("x", null, "ta", null).target()).isEqualTo("ta");
        assertThat(new TranslateRequest("x", null, null, "en").target()).isNull();
        answer("plain");
        assertThat(service.translate(me, new TranslateRequest("x", null, "pt-BR", null)).text()).isEqualTo("plain");
        assertThat(system()).contains("into pt-BR (language tag pt-BR)");
    }

    @Test
    void translate_needsAValidLanguage_beforeAnythingElse() {
        model.on = false;
        assertThatThrownBy(() -> service.translate(me, new TranslateRequest("x", null, null, null))).satisfies(t -> assertThat(code(t)).isEqualTo(ErrorCode.BAD_REQUEST));
        assertThatThrownBy(() -> service.translate(me, new TranslateRequest("x", "english please", null, null))).satisfies(t -> assertThat(code(t)).isEqualTo(ErrorCode.BAD_REQUEST));
        verifyNoInteractions(rateLimiter);
    }

    @Test
    void translate_withoutProviderOrAnswer_is409() {
        model.on = false;
        assertThatThrownBy(() -> service.translate(me, new TranslateRequest("x", "te", null, null)))
                .hasMessage("Translation isn't available right now.").satisfies(t -> assertThat(code(t)).isEqualTo(ErrorCode.INVALID_STATE));
        verifyNoInteractions(rateLimiter);
        model.on = true;
        model.reply = Optional.empty();
        assertThatThrownBy(() -> service.translate(me, new TranslateRequest("x", "te", null, null))).hasMessage("Translation isn't available right now.");
        answer("   ");
        assertThatThrownBy(() -> service.translate(me, new TranslateRequest("x", "te", null, null))).hasMessage("Translation isn't available right now.");
        model.reply = Optional.of(new Reply(null, List.of()));
        assertThatThrownBy(() -> service.translate(me, new TranslateRequest("x", "te", null, null))).hasMessage("Translation isn't available right now.");
        assertThat(metrics.counter("exiwave.assistant.translate").count()).isZero();
    }

    @Test
    void translationParsing_edgeCases() {
        assertThat(AssistantTextService.parseTranslation("  {\"text\":\"Hi\"}  ", mapper)).isEqualTo(new TranslateResult("Hi", null));
        assertThat(AssistantTextService.parseTranslation("```\n{\"sourceLang\":\"hi-IN\",\"text\":\"Hi\"}\n```", mapper)).isEqualTo(new TranslateResult("Hi", "hi-in"));
        // JSON but not the expected shape → the whole answer is the translation
        assertThat(AssistantTextService.parseTranslation("[1,2]", mapper).text()).isEqualTo("[1,2]");
        assertThat(AssistantTextService.parseTranslation("{\"text\":5}", mapper).text()).isEqualTo("{\"text\":5}");
        assertThat(AssistantTextService.parseTranslation("{\"other\":\"x\"}", mapper).text()).isEqualTo("{\"other\":\"x\"}");
        assertThat(AssistantTextService.parseTranslation("“Good night”", mapper).text()).isEqualTo("Good night");
    }

    @Test
    void stripQuotes_onlyRemovesAMatchingOuterPair() {
        assertThat(AssistantTextService.stripQuotes(" \" hi \" ")).isEqualTo("hi");
        assertThat(AssistantTextService.stripQuotes("“hi”")).isEqualTo("hi");
        assertThat(AssistantTextService.stripQuotes("\"")).isEqualTo("\"");
        assertThat(AssistantTextService.stripQuotes("\"\"")).isEqualTo("");
        assertThat(AssistantTextService.stripQuotes("\"hi")).isEqualTo("\"hi");
        assertThat(AssistantTextService.stripQuotes("hi\"")).isEqualTo("hi\"");
        assertThat(AssistantTextService.stripQuotes("“hi")).isEqualTo("“hi");
        assertThat(AssistantTextService.stripQuotes("hi”")).isEqualTo("hi”");
        assertThat(AssistantTextService.stripQuotes("\"hi”")).isEqualTo("\"hi”");
        assertThat(AssistantTextService.stripQuotes("say \"hi\" now")).isEqualTo("say \"hi\" now");
    }

    @Test
    void translatableLanguagesAreTheNamedOnes() {
        assertThat(AssistantTextService.translatableLanguages()).contains("en", "te", "ta", "hi").hasSize(10);
    }

    // ------------------------------------------------------------------ rewrite

    @Test
    void rewrite_eachStyleHasItsOwnInstruction() {
        Map<String, String> how = Map.of("friendly", "warmer and more friendly", "formal", "more formal and professional",
                "shorter", "shorter and more concise", "fix", "Fix only spelling, grammar and punctuation", "polish", "Polish it so it reads clearly");
        for (var e : how.entrySet()) {
            answer("\"Done " + e.getKey() + "\"");
            var r = service.rewrite(me, new RewriteRequest("pls come tmrw", e.getKey()));
            assertThat(r.text()).isEqualTo("Done " + e.getKey());
            assertThat(system()).as(e.getKey()).contains(e.getValue()).contains("Respond with ONLY the rewritten message");
            for (var other : how.entrySet()) if (!other.getKey().equals(e.getKey())) assertThat(system()).doesNotContain(other.getValue());
            assertThat(user()).isEqualTo("pls come tmrw");
            assertThat(metrics.counter("exiwave.assistant.rewrite", "style", e.getKey()).count()).isEqualTo(1.0);
        }
        verify(rateLimiter, times(5)).check("exi:rewrite:" + me.userId(), 30, Duration.ofHours(1));
    }

    @Test
    void rewrite_withoutProvider_orBlankAnswer_is409() {
        model.on = false;
        assertThatThrownBy(() -> service.rewrite(me, new RewriteRequest("hi", "polish")))
                .hasMessage("Writing help isn't available right now.").satisfies(t -> assertThat(code(t)).isEqualTo(ErrorCode.INVALID_STATE));
        verifyNoInteractions(rateLimiter);
        model.on = true;
        answer("\"  \"");
        assertThatThrownBy(() -> service.rewrite(me, new RewriteRequest("hi", "polish"))).hasMessage("Writing help isn't available right now.");
        model.fail = new RuntimeException("down");
        assertThatThrownBy(() -> service.rewrite(me, new RewriteRequest("hi", "polish"))).hasMessage("Writing help isn't available right now.");
        assertThat(metrics.counter("exiwave.assistant.rewrite", "style", "polish").count()).isZero();
    }

    @Test
    void summarize_isCounted() {
        answer("All good.");
        service.summarize(me, new SummarizeRequest(List.of(new SummaryMessage("A", "hi", null)), null));
        assertThat(metrics.counter("exiwave.assistant.summarize").count()).isEqualTo(1.0);
        assertThat(system()).contains("in English (language tag en)");
    }
}
