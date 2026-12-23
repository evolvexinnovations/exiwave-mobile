package com.exiwave.messaging.kafka;

import com.exiwave.common.config.ExiWaveProperties;
import com.exiwave.common.events.DomainEvents;
import com.exiwave.messaging.MessageEnvelope;
import com.exiwave.messaging.MessagingRepositories;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.micrometer.core.instrument.MeterRegistry;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.util.UUID;

/**
 * Transactional outbox, write side (23 Dec). Replaces the old after-commit "fire and forget" bridge, which
 * dropped events when its in-memory queue was full, for 60 s after any Kafka error, and on every restart.
 *
 * Runs INSIDE the send's transaction (a plain {@code @EventListener}, not after commit): the message, its
 * delivery rows and its outbox rows commit together or not at all. No Kafka call happens here, so a slow or
 * broken cluster can never slow a send down; {@link MessageOutboxRelay} publishes the rows afterwards.
 *
 * Writes two kinds of event, both keyed by conversation:
 * <ul>
 *   <li>message.created for every chat envelope (MessagingService publishes MessageCreated);</li>
 *   <li>push.requested for every message push ("msg:..." dedupe keys) — consumed by push-dispatch.</li>
 * </ul>
 */
@Component
@ConditionalOnProperty(prefix = "exiwave.kafka", name = "enabled", havingValue = "true")
public class MessageOutboxWriter {
    private static final Logger log = LoggerFactory.getLogger(MessageOutboxWriter.class);

    private final JdbcTemplate jdbc;
    private final MessagingRepositories.Envelopes envelopes;
    private final ObjectMapper mapper;
    private final ExiWaveProperties props;
    private final MeterRegistry metrics;
    private final Clock clock;
    private final MessageOutboxRelay relay;

    public MessageOutboxWriter(JdbcTemplate jdbc, MessagingRepositories.Envelopes envelopes, ObjectMapper mapper,
                               ExiWaveProperties props, MeterRegistry metrics, Clock clock, MessageOutboxRelay relay) {
        this.jdbc = jdbc;
        this.envelopes = envelopes;
        this.mapper = mapper;
        this.props = props;
        this.metrics = metrics;
        this.clock = clock;
        this.relay = relay;
    }

    @EventListener
    public void onMessageCreated(DomainEvents.MessageCreated e) {
        requireTransaction();
        MessageEnvelope env = envelopes.findById(e.envelopeId())
                .orElseThrow(() -> new IllegalStateException("envelope " + e.envelopeId() + " not visible in its own transaction"));
        String conversation = conversationOf(env, e.conversationKey());
        MessageEvent ev = new MessageEvent(MessageEvent.SCHEMA, env.getId(), MessageEvent.MESSAGE_CREATED, env.getId(),
                env.getClientMessageId(), conversation, env.getConvSeq(), env.getConversationType(), env.getSenderId(),
                env.getRecipientUserId(), env.getGroupId(), env.getContentType(), env.getCreatedAt(), null);
        insert(ev);
    }

    @EventListener
    public void onPushRequested(DomainEvents.PushRequested e) {
        // Only chat-message pushes ride the outbox; calls, statuses, etc. keep their own direct path.
        if (e.dedupeKey() == null || !e.dedupeKey().startsWith("msg:")) return;
        if (!TransactionSynchronizationManager.isActualTransactionActive()) return;
        UUID envelopeId = envelopeIdOf(e.dedupeKey());
        MessageEnvelope env = envelopeId == null ? null : envelopes.findById(envelopeId).orElse(null);
        if (env == null) return;
        String conversation = conversationOf(env, null);
        MessageEvent.Push push = new MessageEvent.Push(e.userId(), e.onlyDeviceId(), e.type(), e.dedupeKey(), e.data(),
                e.highPriority(), e.bypassQuietHours());
        MessageEvent ev = new MessageEvent(MessageEvent.SCHEMA, MessageEvent.pushEventId(e.dedupeKey()), MessageEvent.PUSH_REQUESTED,
                env.getId(), env.getClientMessageId(), conversation, env.getConvSeq(), env.getConversationType(), env.getSenderId(),
                env.getRecipientUserId(), env.getGroupId(), env.getContentType(), env.getCreatedAt(), push);
        insert(ev);
    }

    /** Wake the relay the moment the transaction commits (it also polls, so this is only about speed). */
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    public void afterCommit(DomainEvents.MessageCreated e) { relay.kick(); }

    private void insert(MessageEvent ev) {
        String json = ev.toJson(mapper); // validates: a malformed event fails the send instead of poisoning the topic
        Instant now = clock.instant();
        int rows = jdbc.update("""
                INSERT INTO message_outbox (id, event_id, event_type, topic, msg_key, payload, state, attempts, next_attempt_at, created_at)
                VALUES (?, ?, ?, ?, ?, ?, 'PENDING', 0, ?, ?) ON CONFLICT (event_id) DO NOTHING""",
                UUID.randomUUID(), ev.eventId(), ev.type(), props.kafka().topicMessageCreated(), ev.conversationId(), json,
                Timestamp.from(now), Timestamp.from(now));
        metrics.counter("exiwave.kafka.outbox_written", "type", ev.type(), "result", rows == 1 ? "new" : "duplicate").increment();
        try (var a = MDC.putCloseable("messageId", String.valueOf(ev.messageId()));
             var b = MDC.putCloseable("conversationId", ev.conversationId())) {
            log.debug("outbox {} event {} seq {}", ev.type(), ev.eventId(), ev.convSeq());
        }
    }

    /** The envelope's own conversation key (set by the database); falls back to the caller's, then the recipient. */
    static String conversationOf(MessageEnvelope env, String fallback) {
        if (env.getConversationKey() != null) return env.getConversationKey();
        if (fallback != null && !fallback.isBlank()) return fallback;
        if (env.getGroupId() != null) return "g:" + env.getGroupId();
        return "u:" + (env.getRecipientUserId() != null ? env.getRecipientUserId() : env.getSenderId());
    }

    /** "msg:&lt;envelopeId&gt;:&lt;deviceId&gt;" → envelopeId. */
    static UUID envelopeIdOf(String dedupeKey) {
        String[] parts = dedupeKey.split(":");
        if (parts.length < 2) return null;
        try { return UUID.fromString(parts[1]); } catch (IllegalArgumentException ex) { return null; }
    }

    private static void requireTransaction() {
        if (!TransactionSynchronizationManager.isActualTransactionActive())
            throw new IllegalStateException("MessageCreated must be published inside the send transaction (outbox)");
    }
}
