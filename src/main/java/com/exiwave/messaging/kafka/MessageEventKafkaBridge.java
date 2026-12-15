package com.exiwave.messaging.kafka;

import com.exiwave.common.config.ExiWaveProperties;
import com.exiwave.common.events.DomainEvents;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.micrometer.core.instrument.MeterRegistry;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Additive event-backbone bridge: publishes committed message envelopes to Kafka so realtime fan-out,
 * push dispatch and receipt aggregation can eventually run as independent, horizontally-scalable
 * consumer groups instead of inline in the request thread (see RealtimeRouter / NotificationService,
 * which still own actual delivery today — this bridge changes nothing about them yet).
 *
 * AFTER_COMMIT, like RealtimeRouter/NotificationService: never fires for a send that rolled back, and
 * never races the transaction that created the envelope.
 */
@Component
@ConditionalOnProperty(prefix = "exiwave.kafka", name = "enabled", havingValue = "true")
public class MessageEventKafkaBridge {
    private static final Logger log = LoggerFactory.getLogger(MessageEventKafkaBridge.class);

    private final KafkaTemplate<String, String> kafka;
    private final ExiWaveProperties props;
    private final ObjectMapper mapper;
    private final MeterRegistry metrics;
    private final KafkaPublishHealth health;

    public MessageEventKafkaBridge(KafkaTemplate<String, String> exiwaveKafkaTemplate, ExiWaveProperties props,
                                    ObjectMapper mapper, MeterRegistry metrics, KafkaPublishHealth health) {
        this.kafka = exiwaveKafkaTemplate;
        this.props = props;
        this.mapper = mapper;
        this.metrics = metrics;
        this.health = health;
    }

    /**
     * 11 Dec (owner: "before it used to deliver on time, after implementing [Kafka] it's behaving like this"):
     * this listener used to call kafka.send() right here, on the sender's request thread - and send() blocks
     * for up to max.block.ms (was the 60 s default) waiting for topic metadata, which never arrived (the topics
     * didn't exist). Every message send held a server thread for a minute; under a burst the thread pool ran
     * dry and sends, key fetches, syncs and acks all slowed down or timed out. Now: the publish runs on its
     * own small worker (never the request thread, never the shared background pool), a full queue drops the
     * event instead of waiting, the producer gives up after 3 s (KafkaConfig), and after a failure publishing
     * pauses for a minute (KafkaPublishHealth) instead of failing on every message.
     */
    private final java.util.concurrent.ThreadPoolExecutor worker = new java.util.concurrent.ThreadPoolExecutor(
            1, 1, 0L, java.util.concurrent.TimeUnit.MILLISECONDS, new java.util.concurrent.ArrayBlockingQueue<>(2000),
            r -> { Thread t = new Thread(r, "kafka-bridge"); t.setDaemon(true); return t; },
            (r, pool) -> metricsDropped());

    private void metricsDropped() { metrics.counter("exiwave.kafka.publish_dropped", "topic", "message.created").increment(); }

    @jakarta.annotation.PreDestroy
    void stop() { worker.shutdownNow(); }

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    public void onMessageCreated(DomainEvents.MessageCreated e) {
        if (health.shouldSkip()) return;
        worker.execute(() -> publish(e));
    }

    private void publish(DomainEvents.MessageCreated e) {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("envelopeId", e.envelopeId().toString());
        payload.put("conversationType", e.conversationType());
        payload.put("conversationKey", e.conversationKey());
        payload.put("senderId", e.senderId().toString());
        payload.put("recipientUserId", e.recipientUserId() == null ? null : e.recipientUserId().toString());
        payload.put("groupId", e.groupId() == null ? null : e.groupId().toString());
        payload.put("contentType", e.contentType());
        payload.put("sequence", e.sequence());
        payload.put("createdAt", e.createdAt().toString());
        try {
            String json = mapper.writeValueAsString(payload);
            // Keyed by conversationKey: Kafka's per-partition ordering then matches per-conversation ordering.
            kafka.send(props.kafka().topicMessageCreated(), e.conversationKey(), json).whenComplete((ok, err) -> {
                if (err == null) {
                    health.recordSuccess();
                    metrics.counter("exiwave.kafka.published", "topic", "message.created").increment();
                } else {
                    metrics.counter("exiwave.kafka.publish_failed", "topic", "message.created").increment();
                    health.recordFailure(props.kafka().topicMessageCreated(), err);
                }
            });
        } catch (Exception ex) {
            // Never blocks or breaks the send path — the DB-driven delivery path (already committed) is
            // still the source of truth; a missed Kafka publish only delays the (not-yet-live) consumer path.
            metrics.counter("exiwave.kafka.publish_failed", "topic", "message.created").increment();
            health.recordFailure(props.kafka().topicMessageCreated(), ex);
            log.warn("Kafka publish failed for envelope {}: {} - {}", e.envelopeId(), ex.getClass().getSimpleName(), ex.getMessage());
        }
    }
}
