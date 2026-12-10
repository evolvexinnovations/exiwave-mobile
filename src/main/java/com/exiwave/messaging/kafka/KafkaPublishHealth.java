package com.exiwave.messaging.kafka;

import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.Instant;
import java.util.concurrent.atomic.AtomicReference;

/**
 * 10 Dec: the admin Kafka tab showed a bare failure COUNT with nothing to act on - MessageEventKafkaBridge
 * only ever logged the exception's simple class name, and kafka.send() throws most real failures (the
 * producer can't reach/authenticate to the MSK cluster) synchronously from waitOnMetadata(), before the
 * record is even queued, so every attempt fails identically. This holds the most recent failure's real
 * type + message + timestamp so the admin console can show WHY, not just a count.
 */
@Component
public class KafkaPublishHealth {
    public record LastError(String type, String message, Instant at, String topic) {}

    private final Clock clock;
    private final AtomicReference<LastError> lastError = new AtomicReference<>();

    public KafkaPublishHealth(Clock clock) { this.clock = clock; }

    public void recordFailure(String topic, Throwable ex) {
        // Unwrap one level: Kafka wraps the real cause (e.g. a TimeoutException reaching the broker,
        // or an IAM/SASL auth failure) in its own exception types more often than not.
        Throwable real = ex.getCause() != null ? ex.getCause() : ex;
        lastError.set(new LastError(real.getClass().getSimpleName(), String.valueOf(real.getMessage()), clock.instant(), topic));
    }

    public LastError lastError() { return lastError.get(); }
}
