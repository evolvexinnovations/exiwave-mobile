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

    /** 11 Dec: after a failure, publishing pauses this long (one probe per pause) instead of failing every message. */
    static final java.time.Duration COOL_DOWN = java.time.Duration.ofSeconds(60);

    private final Clock clock;
    private final AtomicReference<LastError> lastError = new AtomicReference<>();
    private final AtomicReference<Instant> pausedUntil = new AtomicReference<>(Instant.EPOCH);
    private final java.util.concurrent.atomic.AtomicLong skipped = new java.util.concurrent.atomic.AtomicLong();

    public KafkaPublishHealth(Clock clock) { this.clock = clock; }

    public void recordFailure(String topic, Throwable ex) {
        // Unwrap one level: Kafka wraps the real cause (e.g. a TimeoutException reaching the broker,
        // or an IAM/SASL auth failure) in its own exception types more often than not.
        Throwable real = ex.getCause() != null ? ex.getCause() : ex;
        lastError.set(new LastError(real.getClass().getSimpleName(), String.valueOf(real.getMessage()), clock.instant(), topic));
        pausedUntil.set(clock.instant().plus(COOL_DOWN));
    }

    /** A publish went through: stop pausing. */
    public void recordSuccess() { pausedUntil.set(Instant.EPOCH); }

    /** True while publishing is paused after a failure; the first call after the pause lets one probe through. */
    public boolean shouldSkip() {
        Instant until = pausedUntil.get();
        Instant now = clock.instant();
        if (!now.isBefore(until)) {
            // pause over: let exactly one caller probe, the rest keep skipping until it reports back
            if (until.equals(Instant.EPOCH) || pausedUntil.compareAndSet(until, now.plus(COOL_DOWN))) return false;
        }
        skipped.incrementAndGet();
        return true;
    }

    public long skipped() { return skipped.get(); }

    public LastError lastError() { return lastError.get(); }
}
