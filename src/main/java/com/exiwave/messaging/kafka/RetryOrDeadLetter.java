package com.exiwave.messaging.kafka;

import com.exiwave.common.config.ExiWaveProperties;
import io.micrometer.core.instrument.MeterRegistry;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.apache.kafka.clients.producer.ProducerRecord;
import org.apache.kafka.common.header.Header;
import org.apache.kafka.common.header.internals.RecordHeader;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.kafka.listener.ConsumerRecordRecoverer;
import org.springframework.kafka.support.KafkaUtils;
import org.springframework.stereotype.Component;

import java.nio.charset.StandardCharsets;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.TimeUnit;

/**
 * Where a record goes after its consumer failed it (23 Dec). Never silently dropped:
 * <ol>
 *   <li>a transient failure → the group's retry topic, with the attempt number and a "not before" time
 *       (backoff from {@code exiwave.kafka.retry-delays}: 2 s, 10 s, 30 s, 60 s, 60 s);</li>
 *   <li>retries used up, or the record is malformed (never worth retrying) → the dead-letter topic, with the
 *       group and the error;</li>
 *   <li>the dead-letter topic can't be written either → the kafka_dead_letter table;</li>
 *   <li>even that fails → this throws, the offset is NOT committed, and Kafka hands the record over again.</li>
 * </ol>
 */
@Component
@ConditionalOnProperty(prefix = "exiwave.kafka", name = "enabled", havingValue = "true")
public class RetryOrDeadLetter implements ConsumerRecordRecoverer {
    private static final Logger log = LoggerFactory.getLogger(RetryOrDeadLetter.class);

    private final ObjectProvider<KafkaTemplate<String, String>> kafka;
    private final ExiWaveProperties props;
    private final JdbcTemplate jdbc;
    private final MeterRegistry metrics;
    private final Clock clock;

    public RetryOrDeadLetter(ObjectProvider<KafkaTemplate<String, String>> kafka, ExiWaveProperties props, JdbcTemplate jdbc,
                             MeterRegistry metrics, Clock clock) {
        this.kafka = kafka;
        this.props = props;
        this.jdbc = jdbc;
        this.metrics = metrics;
        this.clock = clock;
    }

    @Override
    public void accept(ConsumerRecord<?, ?> rec, Exception ex) {
        String group = DeliveryTopics.baseGroup(KafkaUtils.getConsumerGroupId());
        Throwable root = rootCause(ex);
        int attempt = intHeader(rec, DeliveryTopics.H_ATTEMPT);
        List<Duration> delays = props.kafka().delays();
        boolean invalid = root instanceof MessageEvent.InvalidEventException;
        String key = rec.key() == null ? null : rec.key().toString();
        String value = rec.value() == null ? "" : rec.value().toString();
        String error = (root.getClass().getSimpleName() + ": " + root.getMessage());
        if (error.length() > 900) error = error.substring(0, 900);
        try (var a = MDC.putCloseable("conversationId", String.valueOf(key));
             var b = MDC.putCloseable("consumerGroup", group);
             var m = MDC.putCloseable("messageId", messageIdOf(value))) {
            if (!invalid && attempt < delays.size()) {
                Instant notBefore = clock.instant().plus(delays.get(attempt));
                String topic = DeliveryTopics.retry(props, group);
                publish(topic, key, value, List.of(
                        header(DeliveryTopics.H_ATTEMPT, String.valueOf(attempt + 1)),
                        header(DeliveryTopics.H_NOT_BEFORE, notBefore.toString()),
                        header(DeliveryTopics.H_GROUP, group),
                        header(DeliveryTopics.H_ERROR, error),
                        header(DeliveryTopics.H_ORIGINAL_TOPIC, DeliveryTopics.main(props))));
                metrics.counter("exiwave.kafka.retry_scheduled", "group", group).increment();
                log.warn("event failed in {} (attempt {}), retrying after {}: {}", group, attempt, delays.get(attempt), error);
                return;
            }
            try {
                publish(DeliveryTopics.dlq(props), key, value, List.of(
                        header(DeliveryTopics.H_ATTEMPT, String.valueOf(attempt)),
                        header(DeliveryTopics.H_GROUP, group),
                        header(DeliveryTopics.H_ERROR, error),
                        header(DeliveryTopics.H_ORIGINAL_TOPIC, DeliveryTopics.main(props))));
                metrics.counter("exiwave.kafka.dead_lettered", "group", group, "reason", invalid ? "invalid" : "exhausted").increment();
                log.error("event dead-lettered by {} after {} attempts: {}", group, attempt, error);
            } catch (RuntimeException dlqDown) {
                // Last resort: the database. If this throws too, the offset isn't committed and the record comes back.
                jdbc.update("INSERT INTO kafka_dead_letter (id, topic, msg_key, payload, consumer_group, error, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
                        UUID.randomUUID(), rec.topic(), key, value, group, error, Timestamp.from(clock.instant()));
                metrics.counter("exiwave.kafka.dead_lettered", "group", group, "reason", "db_fallback").increment();
                log.error("dead-letter topic unavailable ({}); event stored in kafka_dead_letter: {}", dlqDown.getMessage(), error);
            }
        }
    }

    private void publish(String topic, String key, String value, List<Header> headers) {
        KafkaTemplate<String, String> t = kafka.getIfAvailable();
        if (t == null) throw new IllegalStateException("no Kafka producer");
        try {
            t.send(new ProducerRecord<>(topic, null, key, value, headers)).get(10, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException(e);
        } catch (Exception e) {
            throw new IllegalStateException("publish to " + topic + " failed: " + e.getMessage(), e);
        }
    }

    /** The event's messageId for the log context, read leniently (a malformed record just logs "unknown"). */
    static String messageIdOf(String json) {
        java.util.regex.Matcher m = java.util.regex.Pattern.compile("\"messageId\"\\s*:\\s*\"([0-9a-fA-F-]{36})\"").matcher(json == null ? "" : json);
        return m.find() ? m.group(1) : "unknown";
    }

    static Throwable rootCause(Throwable t) {
        Throwable r = t;
        while (r.getCause() != null && r.getCause() != r) r = r.getCause();
        // Keep an InvalidEventException even when something wrapped it higher up.
        Throwable c = t;
        while (c != null) {
            if (c instanceof MessageEvent.InvalidEventException) return c;
            c = c.getCause();
        }
        return r;
    }

    static int intHeader(ConsumerRecord<?, ?> rec, String name) {
        Header h = rec.headers().lastHeader(name);
        if (h == null) return 0;
        try { return Integer.parseInt(new String(h.value(), StandardCharsets.UTF_8)); } catch (NumberFormatException e) { return 0; }
    }

    static String stringHeader(ConsumerRecord<?, ?> rec, String name) {
        Header h = rec.headers().lastHeader(name);
        return h == null ? null : new String(h.value(), StandardCharsets.UTF_8);
    }

    private static Header header(String k, String v) { return new RecordHeader(k, v.getBytes(StandardCharsets.UTF_8)); }
}
