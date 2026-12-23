package com.exiwave.messaging.kafka;

import com.exiwave.common.config.ExiWaveProperties;
import io.micrometer.core.instrument.MeterRegistry;
import org.apache.kafka.clients.producer.ProducerRecord;
import org.apache.kafka.common.header.internals.RecordHeader;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.event.EventListener;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

import java.nio.charset.StandardCharsets;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Transactional outbox, publish side (23 Dec). Takes PENDING rows in creation order and publishes them with the
 * idempotent, acks=all producer. A row becomes PUBLISHED only after the broker acknowledged it; a failure leaves
 * it PENDING with a growing backoff (2 s, 4 s, 8 s ... capped at 5 min) and the error kept for the admin page.
 * Nothing is ever dropped or skipped — a broken cluster just means rows wait.
 *
 * <ul>
 *   <li><b>One relay at a time</b>, across all backend instances (a Postgres advisory lock held for the batch):
 *       two relays could otherwise publish one conversation's events out of order.</li>
 *   <li><b>Per-conversation order</b>: when a row fails, later rows of the same conversation in that batch are
 *       held back too, so they never overtake it.</li>
 *   <li><b>At-least-once</b>: a crash after the broker acknowledged but before the row is marked publishes the
 *       row again on the next run — consumers dedupe on eventId (kafka_processed_event).</li>
 *   <li>Its own thread: never a request thread, never the shared background pool. Woken right after each send's
 *       commit ({@link #kick()}) and every 500 ms regardless.</li>
 * </ul>
 */
@Component
@ConditionalOnProperty(prefix = "exiwave.kafka", name = "enabled", havingValue = "true")
public class MessageOutboxRelay {
    private static final Logger log = LoggerFactory.getLogger(MessageOutboxRelay.class);
    /** Advisory lock id for "the outbox relay" (any constant unique in this database). */
    static final long LOCK_ID = 0x6578_6977_6176_6501L;
    static final int BATCH = 200;
    static final Duration ACK_WAIT = Duration.ofSeconds(15);
    static final Duration MAX_BACKOFF = Duration.ofMinutes(5);

    private final JdbcTemplate jdbc;
    private final TransactionTemplate tx;
    private final MeterRegistry metrics;
    private final KafkaPublishHealth health;
    private final Clock clock;
    private final ExiWaveProperties props;
    private volatile OutboxPublisher publisher;

    private final ScheduledExecutorService loop = Executors.newSingleThreadScheduledExecutor(r -> {
        Thread t = new Thread(r, "kafka-outbox-relay");
        t.setDaemon(true);
        return t;
    });
    private final AtomicBoolean kicked = new AtomicBoolean();

    public MessageOutboxRelay(JdbcTemplate jdbc, TransactionTemplate tx, MeterRegistry metrics, KafkaPublishHealth health,
                              Clock clock, ExiWaveProperties props) {
        this.jdbc = jdbc;
        this.tx = tx;
        this.metrics = metrics;
        this.health = health;
        this.clock = clock;
        this.props = props;
    }

    @Autowired(required = false)
    void kafkaTemplate(KafkaTemplate<String, String> exiwaveKafkaTemplate) {
        if (exiwaveKafkaTemplate != null && publisher == null) publisher = kafkaPublisher(exiwaveKafkaTemplate);
    }

    /** Tests: swap the broker for a stub (e.g. one that fails like a broker that is down). */
    public void usePublisher(OutboxPublisher p) { this.publisher = p; }

    public static OutboxPublisher kafkaPublisher(KafkaTemplate<String, String> kafka) {
        return (topic, key, payload, headers) -> {
            ProducerRecord<String, String> rec = new ProducerRecord<>(topic, key, payload);
            headers.forEach((k, v) -> rec.headers().add(new RecordHeader(k, v.getBytes(StandardCharsets.UTF_8))));
            try {
                return kafka.send(rec);
            } catch (RuntimeException e) { // metadata wait failed (broker down, topic missing): fail this record, not the relay
                return CompletableFuture.failedFuture(e);
            }
        };
    }

    @EventListener(ApplicationReadyEvent.class)
    public void start() {
        if (!props.kafka().relayOn()) return;
        loop.scheduleWithFixedDelay(this::drainQuietly, 1_000, 500, TimeUnit.MILLISECONDS);
    }

    @jakarta.annotation.PreDestroy
    void stop() { loop.shutdownNow(); }

    /** Run soon (coalesced): called after a send commits. */
    public void kick() {
        if (!props.kafka().relayOn() || loop.isShutdown()) return;
        if (kicked.compareAndSet(false, true)) {
            try {
                loop.execute(() -> { kicked.set(false); drainQuietly(); });
            } catch (RejectedExecutionException ignored) {
                kicked.set(false);
            }
        }
    }

    private void drainQuietly() {
        try {
            drain();
        } catch (Exception e) {
            log.warn("outbox relay run failed: {}: {}", e.getClass().getSimpleName(), e.getMessage());
        }
    }

    /** Publish until nothing due is left (or a batch made no progress). Returns rows published. */
    public int drain() {
        int total = 0;
        for (int i = 0; i < 50; i++) {
            Batch b = runOnce();
            total += b.published();
            if (b.taken() < BATCH || b.published() == 0) break;
        }
        return total;
    }

    record Row(UUID id, UUID eventId, String eventType, String topic, String key, String payload, int attempts) {}
    public record Batch(int taken, int published, int failed) {}

    /** One batch in one transaction, under the relay lock. */
    public Batch runOnce() {
        OutboxPublisher pub = publisher;
        if (pub == null) return new Batch(0, 0, 0);
        Batch b = tx.execute(status -> {
            Boolean locked = jdbc.queryForObject("SELECT pg_try_advisory_xact_lock(?)", Boolean.class, LOCK_ID);
            if (!Boolean.TRUE.equals(locked)) return new Batch(0, 0, 0);
            Instant now = clock.instant();
            // Conversations with a row still waiting out its backoff are left out entirely: nothing later in them may
            // overtake it, and they can't crowd the batch and starve every other conversation either.
            List<Row> rows = jdbc.query("""
                    SELECT id, event_id, event_type, topic, msg_key, payload, attempts FROM message_outbox o
                    WHERE o.state = 'PENDING'
                      AND NOT EXISTS (SELECT 1 FROM message_outbox w WHERE w.state = 'PENDING' AND w.msg_key = o.msg_key AND w.next_attempt_at > ?)
                    ORDER BY o.created_at, o.id LIMIT ? FOR UPDATE""",
                    (rs, n) -> new Row(rs.getObject(1, UUID.class), rs.getObject(2, UUID.class), rs.getString(3), rs.getString(4),
                            rs.getString(5), rs.getString(6), rs.getInt(7)), Timestamp.from(now), BATCH);
            if (rows.isEmpty()) return new Batch(0, 0, 0);
            Map<UUID, CompletableFuture<?>> sent = new LinkedHashMap<>();
            for (Row r : rows) {
                sent.put(r.id(), pub.send(r.topic(), r.key(), r.payload(), Map.of(
                        "exiwave-event-id", r.eventId().toString(), "exiwave-event-type", r.eventType(),
                        "exiwave-schema", String.valueOf(MessageEvent.SCHEMA))));
            }
            int ok = 0, failed = 0;
            Set<String> failedKeys = new HashSet<>();
            for (Row r : rows) {
                CompletableFuture<?> f = sent.get(r.id());
                if (f == null) continue;
                Throwable err = null;
                if (failedKeys.contains(r.key())) err = new IllegalStateException("held back: an earlier event of this conversation failed");
                else {
                    try {
                        f.get(ACK_WAIT.toMillis(), TimeUnit.MILLISECONDS);
                    } catch (ExecutionException e) {
                        err = e.getCause() != null ? e.getCause() : e;
                    } catch (TimeoutException e) {
                        err = e;
                    } catch (InterruptedException e) {
                        Thread.currentThread().interrupt();
                        err = e;
                    }
                }
                try (var a = MDC.putCloseable("eventId", r.eventId().toString());
                     var c = MDC.putCloseable("conversationId", r.key())) {
                    if (err == null) {
                        jdbc.update("UPDATE message_outbox SET state = 'PUBLISHED', published_at = ?, attempts = attempts + 1, last_error = NULL WHERE id = ?",
                                Timestamp.from(clock.instant()), r.id());
                        ok++;
                    } else {
                        failedKeys.add(r.key());
                        int attempts = r.attempts() + 1;
                        jdbc.update("UPDATE message_outbox SET attempts = ?, next_attempt_at = ?, last_error = ? WHERE id = ?",
                                attempts, Timestamp.from(clock.instant().plus(backoff(attempts))), trim(err), r.id());
                        failed++;
                        health.recordFailure(r.topic(), err);
                        log.warn("outbox publish failed (attempt {}), will retry: {}: {}", attempts, err.getClass().getSimpleName(), err.getMessage());
                    }
                }
            }
            return new Batch(rows.size(), ok, failed);
        });
        if (b == null) return new Batch(0, 0, 0);
        if (b.published() > 0) {
            health.recordSuccess();
            metrics.counter("exiwave.kafka.published", "topic", "message.created").increment(b.published());
        }
        if (b.failed() > 0) metrics.counter("exiwave.kafka.publish_failed", "topic", "message.created").increment(b.failed());
        return b;
    }

    /** Rows waiting to be published (admin page / alarms). */
    public long pending() {
        Long n = jdbc.queryForObject("SELECT count(*) FROM message_outbox WHERE state = 'PENDING'", Long.class);
        return n == null ? 0 : n;
    }

    /** Published rows are kept 3 days (for audit/replay), processed-event marks 14 days, then removed. */
    @Scheduled(fixedDelay = 3_600_000, initialDelay = 600_000)
    public void cleanup() {
        Instant now = clock.instant();
        int a = jdbc.update("DELETE FROM message_outbox WHERE state = 'PUBLISHED' AND published_at < ?", Timestamp.from(now.minus(Duration.ofDays(3))));
        int b = jdbc.update("DELETE FROM kafka_processed_event WHERE processed_at < ?", Timestamp.from(now.minus(Duration.ofDays(14))));
        if (a + b > 0) log.info("outbox cleanup: {} published rows, {} processed marks", a, b);
    }

    static Duration backoff(int attempts) {
        long seconds = (long) Math.min(MAX_BACKOFF.toSeconds(), Math.pow(2, Math.min(attempts, 20)));
        return Duration.ofSeconds(seconds);
    }

    private static String trim(Throwable t) {
        String s = t.getClass().getSimpleName() + ": " + t.getMessage();
        return s.length() > 500 ? s.substring(0, 500) : s;
    }
}
