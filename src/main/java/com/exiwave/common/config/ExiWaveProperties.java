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
        @NotNull Retention retention,
        @NotNull Kafka kafka
) {
    public record Security(String jwtSecret, String jwtIssuer, Duration accessTokenTtl, Duration refreshTokenTtl,
                           String hashPepper, List<String> allowedOrigins, String internalApiToken) {}
    public record Auth(Otp otp, @Min(1) int maxSessionsPerUser, Firebase firebase, SingleDevice singleDevice) {
        public record Otp(int length, Duration ttl, int maxAttempts, Duration resendCooldown, String devCode,
                          List<String> testNumbers) {}
        /** Firebase Phone Auth: the app verifies the number with Firebase and presents the ID token here. */
        public record Firebase(String projectId, String certsUrl) {
            public boolean enabled() { return projectId != null && !projectId.isBlank(); }
        }
        /** WhatsApp-style: one active phone + one active linked (web) device per account. */
        public record SingleDevice(boolean enabled) {}
    }
    // Keep exactly ONE constructor: Spring Boot binds records through their sole (canonical) constructor;
    // adding an overload makes the whole `exiwave.sms` block bind as null and the app fails to start.
    public record Sms(String provider, String senderId, String entityId, String templateId, String otpTemplate) {}
    public record Push(String provider, Expo expo, int maxAttempts, int batchSize) {
        public record Expo(String url, String accessToken) {}
    }
    public record Messaging(int maxEnvelopeBytes, Duration queueRetention, int maxPendingPerRecipientDevice, int syncPageSize) {}
    public record Transfer(long maxBytes, Duration sessionTtl, List<String> allowedContentTypes) {}
    public record Status(Duration ttl, int maxPayloadBytes) {}
    public record Calls(Duration ringTimeout, Duration setupTimeout, Duration maxDuration, Turn turn, List<String> stunUris, LiveKit livekit) {
        /** LiveKit (Cloud or self-hosted): when configured, calls carry media through LiveKit rooms instead of P2P WebRTC. */
        public record LiveKit(String url, String apiKey, String apiSecret, Duration tokenTtl) {
            public boolean enabled() { return url != null && !url.isBlank() && apiKey != null && !apiKey.isBlank() && apiSecret != null && !apiSecret.isBlank(); }
        }
        /**
         * TURN relay. Either coturn's REST scheme (sharedSecret → short-lived HMAC credentials) or a
         * hosted provider's static username/credential (e.g. Metered, Twilio NTS static, Xirsys).
         */
        public record Turn(List<String> uris, String sharedSecret, Duration credentialTtl, String username, String credential) {}
    }
    public record Realtime(int maxConnectionsPerUser, Duration presenceTtl, String instanceId) {}
    public record RateLimit(boolean enabled) {}
    public record Assistant(String provider, OpenAi openai, Duration timeout, int dailyQuotaPerUser) {
        public record OpenAi(String baseUrl, String apiKey, String model) {}
    }
    public record Retention(Duration cleanupInterval, Duration deletionGrace, Duration auditRetention) {}
    /** Message-delivery event backbone (Amazon MSK). Off unless EXIWAVE_KAFKA_ENABLED=true. */
    /**
     * {@code security}: "iam" (MSK, default) or "plaintext" (local broker / tests). {@code replicationFactor}: topic
     * replication when the app creates topics (3 on MSK). {@code retryDelays}: wait before each retry-topic attempt;
     * after the last one the event goes to the dead-letter topic. {@code relayEnabled}: run the outbox relay loop.
     */
    public record Kafka(boolean enabled, String bootstrapServers, String topicMessageCreated, String topicMessageReceipt,
                        String security, Integer replicationFactor, java.util.List<Duration> retryDelays, Boolean relayEnabled) {
        public boolean plaintext() { return "plaintext".equalsIgnoreCase(security); }
        public short replication() { return (short) (replicationFactor == null ? 3 : Math.max(1, replicationFactor)); }
        public java.util.List<Duration> delays() {
            return retryDelays == null || retryDelays.isEmpty()
                    ? java.util.List.of(Duration.ofSeconds(2), Duration.ofSeconds(10), Duration.ofSeconds(30), Duration.ofSeconds(60), Duration.ofSeconds(60))
                    : retryDelays;
        }
        public boolean relayOn() { return relayEnabled == null || relayEnabled; }
    }
}
