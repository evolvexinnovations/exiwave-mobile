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

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    public void onMessageCreated(DomainEvents.MessageCreated e) {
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
            kafka.send(props.kafka().topicMessageCreated(), e.conversationKey(), json);
            metrics.counter("exiwave.kafka.published", "topic", "message.created").increment();
        } catch (Exception ex) {
            // Never blocks or breaks the send path — the DB-driven delivery path (already committed) is
            // still the source of truth; a missed Kafka publish only delays the (not-yet-live) consumer path.
            metrics.counter("exiwave.kafka.publish_failed", "topic", "message.created").increment();
            health.recordFailure(props.kafka().topicMessageCreated(), ex);
            log.warn("Kafka publish failed for envelope {}: {} - {}", e.envelopeId(), ex.getClass().getSimpleName(), ex.getMessage());
        }
    }
}
