package com.exiwave.messaging.kafka;

import io.micrometer.core.instrument.MeterRegistry;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.stereotype.Component;

/**
 * Three independent consumer groups reading the same {@code exiwave.message.created} topic — each
 * scales by adding instances to its own group, with no effect on the others (that's the whole point
 * of decoupling via Kafka instead of doing all of this inline in the HTTP request thread).
 *
 * SCAFFOLDING, not yet live: these currently only observe/count what would be processed. The actual
 * fan-out/push/receipt logic stays in RealtimeRouter / NotificationService / the group-tick logic
 * (already correct and tested — see claude/chat-core-diagnosis.md) until each consumer is built out
 * and verified under load, then cut over behind its own flag, per the migration plan in
 * claude/mq-kafka-rabbitmq-rnd-2026-12-10.md. Until then this is purely additive: nothing here can
 * cause a message to be delivered twice or dropped, because nothing here delivers anything yet.
 */
@Component
@ConditionalOnProperty(prefix = "exiwave.kafka", name = "enabled", havingValue = "true")
public class MessageEventConsumers {
    private static final Logger log = LoggerFactory.getLogger(MessageEventConsumers.class);
    private final MeterRegistry metrics;

    public MessageEventConsumers(MeterRegistry metrics) {
        this.metrics = metrics;
    }

    @KafkaListener(topics = "${exiwave.kafka.topic-message-created}", groupId = "realtime-fanout",
            containerFactory = "exiwaveKafkaListenerContainerFactory")
    public void realtimeFanout(String json) {
        metrics.counter("exiwave.kafka.consumed", "group", "realtime-fanout").increment();
        log.debug("realtime-fanout observed: {}", json);
    }

    @KafkaListener(topics = "${exiwave.kafka.topic-message-created}", groupId = "push-dispatch",
            containerFactory = "exiwaveKafkaListenerContainerFactory")
    public void pushDispatch(String json) {
        metrics.counter("exiwave.kafka.consumed", "group", "push-dispatch").increment();
        log.debug("push-dispatch observed: {}", json);
    }

    @KafkaListener(topics = "${exiwave.kafka.topic-message-created}", groupId = "receipt-aggregator",
            containerFactory = "exiwaveKafkaListenerContainerFactory")
    public void receiptAggregator(String json) {
        metrics.counter("exiwave.kafka.consumed", "group", "receipt-aggregator").increment();
        log.debug("receipt-aggregator observed: {}", json);
    }
}
