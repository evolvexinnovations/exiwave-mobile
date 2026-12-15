package com.exiwave.assistant.images;

import com.exiwave.common.ratelimit.RateLimiter;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.micrometer.core.instrument.MeterRegistry;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.jdbc.core.JdbcTemplate;

import java.time.Clock;
import java.time.Duration;

/**
 * exiwave.assistant.images.* — image creation for Exi. Off unless provider = openai-compatible with a model.
 * base-url / api-key default to Exi's chat provider (EXIWAVE_AI_*) so one account can serve both.
 */
@Configuration
public class ExiImagesConfig {
    @Bean
    public QuotaStore exiQuotaStore(JdbcTemplate jdbc) { return new JdbcQuotaStore(jdbc); }

    /** 20 Exi questions a day per account by default; 0 = unlimited. A new day starts at midnight in quota-zone. */
    @Bean
    public ExiQuestions exiQuestions(QuotaStore store, MeterRegistry metrics, Clock clock,
                                     @Value("${exiwave.assistant.daily-question-limit:20}") int limit,
                                     @Value("${exiwave.assistant.quota-zone:Asia/Kolkata}") String zone) {
        return new ExiQuestions(store, metrics, clock, limit, java.time.ZoneId.of(zone));
    }

    @Bean
    public ExiImages exiImages(@Value("${exiwave.assistant.images.provider:none}") String provider,
                               @Value("${exiwave.assistant.images.base-url:}") String baseUrl,
                               @Value("${exiwave.assistant.images.api-key:}") String apiKey,
                               @Value("${exiwave.assistant.images.model:}") String model,
                               @Value("${exiwave.assistant.images.size:1024x1024}") String size,
                               @Value("${exiwave.assistant.images.extra-json:}") String extraJson,
                               @Value("${exiwave.assistant.images.timeout:PT60S}") Duration timeout,
                               @Value("${exiwave.assistant.images.limit-per-user:10}") int limit,
                               @Value("${exiwave.assistant.images.quota-period:day}") String period,
                               @Value("${exiwave.assistant.quota-zone:Asia/Kolkata}") String zone,
                               @Value("${exiwave.assistant.openai.base-url:}") String chatBaseUrl,
                               @Value("${exiwave.assistant.openai.api-key:}") String chatApiKey,
                               QuotaStore store, RateLimiter rateLimiter, MeterRegistry metrics, Clock clock, ObjectMapper mapper,
                               org.springframework.beans.factory.ObjectProvider<com.exiwave.assistant.ExiAccess> access) {
        String base = baseUrl == null || baseUrl.isBlank() ? chatBaseUrl : baseUrl;
        String key = apiKey == null || apiKey.isBlank() ? chatApiKey : apiKey;
        ImageProvider p = ImageProvider.DISABLED;
        if ("openai-compatible".equalsIgnoreCase(provider)) {
            if (base == null || base.isBlank() || key == null || key.isBlank() || model == null || model.isBlank()) {
                throw new IllegalStateException("exiwave.assistant.images.provider=openai-compatible requires a model and a base-url/api-key (own or EXIWAVE_AI_*)");
            }
            p = new OpenAiCompatibleImageProvider(base, key, model, size, extraJson, timeout, mapper);
        }
        ExiImages.Period per = "month".equalsIgnoreCase(period) ? ExiImages.Period.MONTH : "total".equalsIgnoreCase(period) ? ExiImages.Period.TOTAL : ExiImages.Period.DAY;
        ExiImages images = new ExiImages(p, store, rateLimiter, metrics, clock, new ExiImages.Settings(Math.max(0, limit), per, java.time.ZoneId.of(zone)));
        // 11 Dec: an UNLIMITED Exi grant (Admin Console → Exi beta) also means unlimited pictures.
        images.setUnlimited(u -> { var a = access.getIfAvailable(); return a != null && a.hasUnlimitedGrant(u); });
        return images;
    }
}
