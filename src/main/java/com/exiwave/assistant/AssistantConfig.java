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

    /**
     * Exi's model: tool orchestration + answers when a provider is configured, otherwise a no-op that returns empty.
     * 6 Dec: an optional backup provider (EXIWAVE_AI_FALLBACK_*; e.g. OpenAI) answers whenever the main one fails
     * (no credit, bad key, quota, outage). With only the backup set, the backup alone is used.
     */
    /** 29 Dec: hard questions on the bigger model at most N times per person per day (0 = no cap). */
    @Bean
    public BigModelBudget bigModelBudget(com.exiwave.assistant.images.QuotaStore quota, java.time.Clock clock,
                                         @org.springframework.beans.factory.annotation.Value("${exiwave.assistant.big-model:}") String bigModel,
                                         @org.springframework.beans.factory.annotation.Value("${exiwave.assistant.big-daily-per-user:5}") int perUserDaily,
                                         @org.springframework.beans.factory.annotation.Value("${exiwave.assistant.quota-zone:Asia/Kolkata}") String zone) {
        return new BigModelBudget(quota, clock, java.time.ZoneId.of(zone), perUserDaily, notBlank(bigModel));
    }

    @Bean
    public AssistantAnswerer assistantAnswerer(ExiWaveProperties props, ObjectMapper mapper,
                                               @org.springframework.beans.factory.annotation.Value("${exiwave.assistant.big-model:}") String bigModel,
                                               @org.springframework.beans.factory.annotation.Value("${exiwave.assistant.big-max-answer-tokens:4000}") int bigMaxTokens,
                                               org.springframework.beans.factory.ObjectProvider<io.micrometer.core.instrument.MeterRegistry> metrics,
                                               @org.springframework.beans.factory.annotation.Value("${exiwave.assistant.max-answer-tokens:1800}") int maxAnswerTokens,
                                               @org.springframework.beans.factory.annotation.Value("${exiwave.assistant.fallback.base-url:}") String fbUrl,
                                               @org.springframework.beans.factory.annotation.Value("${exiwave.assistant.fallback.api-key:}") String fbKey,
                                               @org.springframework.beans.factory.annotation.Value("${exiwave.assistant.fallback.model:}") String fbModel) {
        AssistantAnswerer backup = backupConfigured(fbUrl, fbKey, fbModel)
                ? new OpenAiCompatibleAnswerer(fbUrl.trim(), fbKey.trim(), fbModel.trim(), props.assistant().timeout(), mapper).withMaxTokens(maxAnswerTokens)
                : null;
        AssistantAnswerer main = null;
        if (backup == null) { if (openAiConfigured(props)) main = new OpenAiCompatibleAnswerer(props, mapper).withMaxTokens(maxAnswerTokens); }
        else if (mainComplete(props)) main = new OpenAiCompatibleAnswerer(props, mapper).withMaxTokens(maxAnswerTokens);
        AssistantAnswerer usual = main != null && backup != null ? new FallbackAnswerer(main, backup, fbModel.trim(), java.time.Clock.systemUTC())
                : main != null ? main : backup;
        // 11 Dec: harder questions to a bigger model on the main provider (EXIWAVE_AI_BIG_MODEL). Blank = off.
        if (usual != null && notBlank(bigModel) && mainComplete(props)) {
            var o = props.assistant().openai();
            AssistantAnswerer big = new OpenAiCompatibleAnswerer(o.baseUrl(), o.apiKey(), bigModel.trim(), props.assistant().timeout().multipliedBy(2), mapper).withMaxTokens(bigMaxTokens);
            return new RoutingAnswerer(usual, big, metrics.getIfAvailable());
        }
        if (usual != null) return usual;
        return new AssistantAnswerer() {
            @Override public java.util.Optional<String> answer(AnswerContext ctx) { return java.util.Optional.empty(); }
            @Override public boolean enabled() { return false; }
        };
    }

    /**
     * The backup needs all three. Half-filled (e.g. URL and model set, key not stored yet) only logs a warning and runs
     * without a backup — it must never stop the server from starting.
     */
    static boolean backupConfigured(String url, String key, String model) {
        boolean any = notBlank(url) || notBlank(key) || notBlank(model);
        if (!any) return false;
        if (!(notBlank(url) && notBlank(key) && notBlank(model))) {
            org.slf4j.LoggerFactory.getLogger(AssistantConfig.class).warn(
                    "Exi backup AI provider is not used: it needs EXIWAVE_AI_FALLBACK_BASE_URL, EXIWAVE_AI_FALLBACK_API_KEY and EXIWAVE_AI_FALLBACK_MODEL (missing: {}{}{})",
                    notBlank(url) ? "" : "BASE_URL ", notBlank(key) ? "" : "API_KEY ", notBlank(model) ? "" : "MODEL");
            return false;
        }
        return true;
    }
    private static boolean mainComplete(ExiWaveProperties props) {
        var a = props.assistant();
        return "openai-compatible".equals(a.provider()) && notBlank(a.openai().baseUrl()) && notBlank(a.openai().apiKey()) && notBlank(a.openai().model());
    }
    private static boolean notBlank(String s) { return s != null && !s.isBlank(); }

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
