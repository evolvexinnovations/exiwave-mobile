package com.exiwave.messaging.kafka;

import com.exiwave.common.events.DomainEvents;
import com.exiwave.messaging.MessagingService;
import com.exiwave.notifications.NotificationService;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.micrometer.core.instrument.MeterRegistry;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.kafka.support.Acknowledgment;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;

/**
 * The delivery consumers on {@code exiwave.message.created} (23 Dec — they used to only count). Each is its own
 * consumer group, with its own retry topic:
 * <ul>
 *   <li><b>push-dispatch</b> (push.requested events): writes the push into push_outbox. The send also writes it
 *       directly right after commit; this path is what still gets the push out if the server died in between.
 *       Both are idempotent (push_outbox.dedupe_key is unique), so the phone gets one notification.</li>
 *   <li><b>realtime-fanout</b> (message.created events): re-sends the "message.new" nudge to every device that
 *       hasn't fetched the message yet (a frame lost between instances is recovered here).</li>
 * </ul>
 * Rules, for both: the event is schema-checked first (a malformed one goes straight to the dead-letter topic);
 * an event already handled by this group is skipped (kafka_processed_event); the offset is committed by hand
 * only after the work succeeded. A failure leaves the offset alone and goes to {@link RetryOrDeadLetter}.
 * Every log line carries messageId, conversationId and eventId.
 */
@Component
@ConditionalOnProperty(prefix = "exiwave.kafka", name = "enabled", havingValue = "true")
public class MessageEventConsumers {
    private static final Logger log = LoggerFactory.getLogger(MessageEventConsumers.class);
    /** A retry record never waits longer than this inside one poll (well under max.poll.interval.ms). */
    static final Duration MAX_WAIT = Duration.ofSeconds(60);

    private final ObjectMapper mapper;
    private final MeterRegistry metrics;
    private final ProcessedEvents processed;
    private final NotificationService notifications;
    private final MessagingService messaging;
    private final TransactionTemplate tx;
    private final Clock clock;
    /** Test hook: runs inside the work, after the processed mark, before commit (to simulate a crash). */
    private volatile Runnable faultInjector = () -> {};

    /** Tests only: simulate a crash in the middle of handling an event (null = no fault). */
    public void setFaultInjector(Runnable r) { this.faultInjector = r == null ? () -> {} : r; }

    public MessageEventConsumers(ObjectMapper mapper, MeterRegistry metrics, ProcessedEvents processed, NotificationService notifications,
                                 MessagingService messaging, TransactionTemplate tx, Clock clock) {
        this.mapper = mapper;
        this.metrics = metrics;
        this.processed = processed;
        this.notifications = notifications;
        this.messaging = messaging;
        this.tx = tx;
        this.clock = clock;
    }

    // ------------------------------------------------------------------ push-dispatch

    @KafkaListener(topics = "${exiwave.kafka.topic-message-created}", groupId = DeliveryTopics.PUSH_DISPATCH,
            containerFactory = "exiwaveKafkaListenerContainerFactory")
    public void pushDispatch(ConsumerRecord<String, String> rec, Acknowledgment ack) {
        handlePush(rec);
        ack.acknowledge();
    }

    @KafkaListener(topics = "${exiwave.kafka.topic-message-created}." + DeliveryTopics.PUSH_DISPATCH + ".retry",
            groupId = DeliveryTopics.PUSH_DISPATCH + "-retry", containerFactory = "exiwaveKafkaRetryContainerFactory")
    public void pushDispatchRetry(ConsumerRecord<String, String> rec, Acknowledgment ack) {
        waitUntilDue(rec);
        handlePush(rec);
        ack.acknowledge();
    }

    void handlePush(ConsumerRecord<String, String> rec) {
        MessageEvent ev = MessageEvent.parse(mapper, rec.value());
        try (var c = context(ev, rec)) {
            if (!MessageEvent.PUSH_REQUESTED.equals(ev.type())) return; // not this group's event
            Boolean fresh = tx.execute(s -> {
                if (!processed.claim(DeliveryTopics.PUSH_DISPATCH, ev.eventId())) return false;
                MessageEvent.Push p = ev.push();
                notifications.enqueue(new DomainEvents.PushRequested(p.userId(), p.deviceId(), p.pushType(), p.dedupeKey(), p.data(),
                        p.highPriority(), p.bypassQuietHours()));
                faultInjector.run();
                return true;
            });
            count(DeliveryTopics.PUSH_DISPATCH, Boolean.TRUE.equals(fresh));
            log.debug("push-dispatch handled ({})", Boolean.TRUE.equals(fresh) ? "new" : "duplicate");
        }
    }

    // ------------------------------------------------------------------ realtime-fanout

    @KafkaListener(topics = "${exiwave.kafka.topic-message-created}", groupId = DeliveryTopics.REALTIME_FANOUT,
            containerFactory = "exiwaveKafkaListenerContainerFactory")
    public void realtimeFanout(ConsumerRecord<String, String> rec, Acknowledgment ack) {
        handleRealtime(rec);
        ack.acknowledge();
    }

    @KafkaListener(topics = "${exiwave.kafka.topic-message-created}." + DeliveryTopics.REALTIME_FANOUT + ".retry",
            groupId = DeliveryTopics.REALTIME_FANOUT + "-retry", containerFactory = "exiwaveKafkaRetryContainerFactory")
    public void realtimeFanoutRetry(ConsumerRecord<String, String> rec, Acknowledgment ack) {
        waitUntilDue(rec);
        handleRealtime(rec);
        ack.acknowledge();
    }

    void handleRealtime(ConsumerRecord<String, String> rec) {
        MessageEvent ev = MessageEvent.parse(mapper, rec.value());
        try (var c = context(ev, rec)) {
            if (!MessageEvent.MESSAGE_CREATED.equals(ev.type())) return;
            if (processed.seen(DeliveryTopics.REALTIME_FANOUT, ev.eventId())) { count(DeliveryTopics.REALTIME_FANOUT, false); return; }
            // Emit first, then mark: a crash in between emits once more (a harmless nudge), never zero times.
            int nudged = messaging.renudge(ev.messageId());
            faultInjector.run();
            processed.claim(DeliveryTopics.REALTIME_FANOUT, ev.eventId());
            count(DeliveryTopics.REALTIME_FANOUT, true);
            log.debug("realtime-fanout nudged {} device(s)", nudged);
        }
    }

    // ------------------------------------------------------------------ shared

    /** Retry records carry "not before": wait out the rest of the backoff (bounded) before running. */
    void waitUntilDue(ConsumerRecord<String, String> rec) {
        String nb = RetryOrDeadLetter.stringHeader(rec, DeliveryTopics.H_NOT_BEFORE);
        if (nb == null) return;
        try {
            long ms = Duration.between(clock.instant(), Instant.parse(nb)).toMillis();
            if (ms > 0) Thread.sleep(Math.min(ms, MAX_WAIT.toMillis()));
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } catch (RuntimeException ignored) { /* unreadable header: run now */ }
    }

    private void count(String group, boolean fresh) {
        metrics.counter("exiwave.kafka.consumed", "group", group, "result", fresh ? "handled" : "duplicate").increment();
    }

    /** Structured-logging context for everything logged while handling one event. */
    interface Ctx extends AutoCloseable { @Override void close(); }

    private static Ctx context(MessageEvent ev, ConsumerRecord<String, String> rec) {
        MDC.put("messageId", String.valueOf(ev.messageId()));
        MDC.put("conversationId", ev.conversationId());
        MDC.put("eventId", String.valueOf(ev.eventId()));
        MDC.put("kafkaOffset", rec.topic() + "/" + rec.partition() + "@" + rec.offset());
        return () -> { MDC.remove("messageId"); MDC.remove("conversationId"); MDC.remove("eventId"); MDC.remove("kafkaOffset"); };
    }
}
