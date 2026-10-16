package com.exiwave.common.config;

import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.validation.annotation.Validated;

import java.time.Duration;
import java.util.List;

/** Typed view of the {@code exiwave.*} configuration tree. */
@Validated
@ConfigurationProperties(prefix = "exiwave")
public record ExiWaveProperties(
        @NotNull Security security,
        @NotNull Auth auth,
        @NotNull Sms sms,
        @NotNull Push push,
        @NotNull Messaging messaging,
        @NotNull Transfer transfer,
        @NotNull Status status,
        @NotNull Calls calls,
        @NotNull Realtime realtime,
        @NotNull RateLimit rateLimit,
        @NotNull Assistant assistant,
        @NotNull Retention retention
) {
    public record Security(String jwtSecret, String jwtIssuer, Duration accessTokenTtl, Duration refreshTokenTtl,
                           String hashPepper, List<String> allowedOrigins, String internalApiToken) {}
    public record Auth(Otp otp, @Min(1) int maxSessionsPerUser) {
        public record Otp(int length, Duration ttl, int maxAttempts, Duration resendCooldown, String devCode,
                          List<String> testNumbers) {}
    }
    public record Sms(String provider, String senderId, String entityId, String templateId) {}
    public record Push(String provider, Expo expo, int maxAttempts, int batchSize) {
        public record Expo(String url, String accessToken) {}
    }
    public record Messaging(int maxEnvelopeBytes, Duration queueRetention, int maxPendingPerRecipientDevice, int syncPageSize) {}
    public record Transfer(long maxBytes, Duration sessionTtl, List<String> allowedContentTypes) {}
    public record Status(Duration ttl, int maxPayloadBytes) {}
    public record Calls(Duration ringTimeout, Duration setupTimeout, Duration maxDuration, Turn turn, List<String> stunUris) {
        public record Turn(List<String> uris, String sharedSecret, Duration credentialTtl) {}
    }
    public record Realtime(int maxConnectionsPerUser, Duration presenceTtl, String instanceId) {}
    public record RateLimit(boolean enabled) {}
    public record Assistant(String provider, OpenAi openai, Duration timeout, int dailyQuotaPerUser) {
        public record OpenAi(String baseUrl, String apiKey, String model) {}
    }
    public record Retention(Duration cleanupInterval, Duration deletionGrace, Duration auditRetention) {}
}
