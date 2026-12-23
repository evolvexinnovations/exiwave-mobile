package com.exiwave.messaging.kafka;

import com.exiwave.common.config.ExiWaveProperties;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.SerializationFeature;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.apache.kafka.clients.producer.ProducerRecord;
import org.apache.kafka.common.header.internals.RecordHeader;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.kafka.core.KafkaTemplate;

import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;

/** 23 Dec: the delivery event path's rules that don't need a broker or a database. */
class DeliveryReliabilityUnitTest {
    static final ObjectMapper MAPPER = new ObjectMapper().registerModule(new JavaTimeModule()).disable(SerializationFeature.WRITE_DATES_AS_TIMESTAMPS);
    static final Clock CLOCK = Clock.fixed(Instant.parse("2026-12-23T10:00:00Z"), ZoneOffset.UTC);

    static MessageEvent created() {
        UUID id = UUID.randomUUID();
        return new MessageEvent(1, id, MessageEvent.MESSAGE_CREATED, id, "c-" + id, "d:a:b", 7L, "DIRECT", UUID.randomUUID(),
                UUID.randomUUID(), null, "text", Instant.now(), null);
    }

    static MessageEvent push(String dedupe) {
        UUID msg = UUID.randomUUID();
        return new MessageEvent(1, MessageEvent.pushEventId(dedupe), MessageEvent.PUSH_REQUESTED, msg, "c", "g:x", 3L, "GROUP", UUID.randomUUID(),
                null, UUID.randomUUID(), "text", Instant.now(),
                new MessageEvent.Push(UUID.randomUUID(), UUID.randomUUID(), "message.new", dedupe, Map.of("k", "v"), true, false));
    }

    // ------------------------------------------------------------------ schema

    @Test
    void schema_roundTripsAndRejectsBadEvents() {
        MessageEvent ok = created();
        assertThat(MessageEvent.parse(MAPPER, ok.toJson(MAPPER))).isEqualTo(ok);
        MessageEvent p = push("msg:e:d");
        assertThat(MessageEvent.parse(MAPPER, p.toJson(MAPPER)).push().dedupeKey()).isEqualTo("msg:e:d");

        assertThatThrownBy(() -> MessageEvent.parse(MAPPER, "not json")).isInstanceOf(MessageEvent.InvalidEventException.class);
        assertThatThrownBy(() -> MessageEvent.parse(MAPPER, "")).isInstanceOf(MessageEvent.InvalidEventException.class);
        assertThatThrownBy(() -> MessageEvent.parse(MAPPER, "{\"schema\":2}")).hasMessageContaining("schema");
        MessageEvent noConv = new MessageEvent(1, ok.eventId(), ok.type(), ok.messageId(), ok.clientMessageId(), " ", 1L, "DIRECT",
                ok.senderId(), null, null, "text", ok.createdAt(), null);
        assertThatThrownBy(noConv::validate).hasMessageContaining("conversationId");
        MessageEvent wrongId = new MessageEvent(1, UUID.randomUUID(), p.type(), p.messageId(), "c", "g:x", 3L, "GROUP", p.senderId(), null,
                p.groupId(), "text", p.createdAt(), p.push());
        assertThatThrownBy(wrongId::validate).hasMessageContaining("eventId");
        // the producer side refuses to write a malformed event (it would fail the send, loudly)
        assertThatThrownBy(() -> noConv.toJson(MAPPER)).isInstanceOf(MessageEvent.InvalidEventException.class);
        // the same push always has the same event id → a second copy can't become a second event
        assertThat(MessageEvent.pushEventId("msg:1:2")).isEqualTo(MessageEvent.pushEventId("msg:1:2")).isNotEqualTo(MessageEvent.pushEventId("msg:1:3"));
    }

    @Test
    void relayBackoff_growsAndCaps() {
        assertThat(MessageOutboxRelay.backoff(1)).isEqualTo(Duration.ofSeconds(2));
        assertThat(MessageOutboxRelay.backoff(3)).isEqualTo(Duration.ofSeconds(8));
        assertThat(MessageOutboxRelay.backoff(30)).isEqualTo(Duration.ofMinutes(5));
    }

    @Test
    void outboxKeys() {
        UUID env = UUID.randomUUID(), dev = UUID.randomUUID();
        assertThat(MessageOutboxWriter.envelopeIdOf("msg:" + env + ":" + dev)).isEqualTo(env);
        assertThat(MessageOutboxWriter.envelopeIdOf("msg:not-a-uuid")).isNull();
        assertThat(DeliveryTopics.baseGroup("push-dispatch-retry")).isEqualTo("push-dispatch");
        assertThat(DeliveryTopics.baseGroup("realtime-fanout")).isEqualTo("realtime-fanout");
        assertThat(RetryOrDeadLetter.messageIdOf("{\"schema\":1,\"messageId\":\"" + env + "\"}")).isEqualTo(env.toString());
        assertThat(RetryOrDeadLetter.messageIdOf("garbage")).isEqualTo("unknown");
    }

    // ------------------------------------------------------------------ retry → DLQ → DB

    static ExiWaveProperties props() {
        ExiWaveProperties p = mock(ExiWaveProperties.class, RETURNS_DEEP_STUBS);
        when(p.kafka().topicMessageCreated()).thenReturn("exiwave.message.created");
        when(p.kafka().delays()).thenReturn(List.of(Duration.ofSeconds(2), Duration.ofSeconds(10)));
        return p;
    }

    @SuppressWarnings("unchecked")
    static ObjectProvider<KafkaTemplate<String, String>> provider(KafkaTemplate<String, String> t) {
        ObjectProvider<KafkaTemplate<String, String>> p = mock(ObjectProvider.class);
        when(p.getIfAvailable()).thenReturn(t);
        return p;
    }

    static ConsumerRecord<String, String> record(String topic, Integer attempt) {
        ConsumerRecord<String, String> r = new ConsumerRecord<>(topic, 0, 5L, "d:a:b", "{}");
        if (attempt != null) r.headers().add(new RecordHeader(DeliveryTopics.H_ATTEMPT, String.valueOf(attempt).getBytes(StandardCharsets.UTF_8)));
        return r;
    }

    static String header(ProducerRecord<String, String> r, String name) {
        return new String(r.headers().lastHeader(name).value(), StandardCharsets.UTF_8);
    }

    @Test
    @SuppressWarnings("unchecked")
    void failure_goesToRetryTopicWithBackoff_thenDeadLetter() {
        KafkaTemplate<String, String> t = mock(KafkaTemplate.class);
        when(t.send(any(ProducerRecord.class))).thenReturn(CompletableFuture.completedFuture(null));
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        RetryOrDeadLetter r = new RetryOrDeadLetter(provider(t), props(), jdbc, new SimpleMeterRegistry(), CLOCK);
        ArgumentCaptor<ProducerRecord<String, String>> sent = ArgumentCaptor.forClass(ProducerRecord.class);

        r.accept(record("exiwave.message.created", null), new IllegalStateException("db down"));
        r.accept(record("exiwave.message.created.push-dispatch.retry", 1), new IllegalStateException("db down"));
        r.accept(record("exiwave.message.created.push-dispatch.retry", 2), new IllegalStateException("db down"));
        verify(t, times(3)).send(sent.capture());
        List<ProducerRecord<String, String>> all = sent.getAllValues();
        // KafkaUtils has no group outside a container: the topic still follows the rule, under "unknown"
        assertThat(all.get(0).topic()).endsWith(".retry");
        assertThat(header(all.get(0), DeliveryTopics.H_ATTEMPT)).isEqualTo("1");
        assertThat(header(all.get(0), DeliveryTopics.H_NOT_BEFORE)).isEqualTo("2026-12-23T10:00:02Z");
        assertThat(header(all.get(1), DeliveryTopics.H_ATTEMPT)).isEqualTo("2");
        assertThat(header(all.get(1), DeliveryTopics.H_NOT_BEFORE)).isEqualTo("2026-12-23T10:00:10Z");
        assertThat(all.get(2).topic()).isEqualTo("exiwave.message.created.dlq");
        assertThat(header(all.get(2), DeliveryTopics.H_ERROR)).contains("db down");
        assertThat(all).allSatisfy(p -> assertThat(p.key()).isEqualTo("d:a:b")); // same partition key all the way
        verifyNoInteractions(jdbc);
    }

    @Test
    @SuppressWarnings("unchecked")
    void malformedEvent_skipsRetries_straightToDeadLetter() {
        KafkaTemplate<String, String> t = mock(KafkaTemplate.class);
        when(t.send(any(ProducerRecord.class))).thenReturn(CompletableFuture.completedFuture(null));
        RetryOrDeadLetter r = new RetryOrDeadLetter(provider(t), props(), mock(JdbcTemplate.class), new SimpleMeterRegistry(), CLOCK);
        r.accept(record("exiwave.message.created", null), new RuntimeException("wrapped", new MessageEvent.InvalidEventException("unknown type x")));
        ArgumentCaptor<ProducerRecord<String, String>> sent = ArgumentCaptor.forClass(ProducerRecord.class);
        verify(t).send(sent.capture());
        assertThat(sent.getValue().topic()).isEqualTo("exiwave.message.created.dlq");
    }

    @Test
    @SuppressWarnings("unchecked")
    void deadLetterTopicDown_keptInDatabase_andIfThatFailsTheRecordIsNotCommitted() {
        KafkaTemplate<String, String> t = mock(KafkaTemplate.class);
        when(t.send(any(ProducerRecord.class))).thenReturn(CompletableFuture.failedFuture(new org.apache.kafka.common.errors.TimeoutException("broker down")));
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        RetryOrDeadLetter r = new RetryOrDeadLetter(provider(t), props(), jdbc, new SimpleMeterRegistry(), CLOCK);
        r.accept(record("exiwave.message.created.push-dispatch.retry", 2), new IllegalStateException("still failing"));
        verify(jdbc).update(contains("INSERT INTO kafka_dead_letter"), any(), anyString(), anyString(), anyString(), anyString(), anyString(), any());

        doThrow(new org.springframework.dao.DataAccessResourceFailureException("db down too")).when(jdbc).update(anyString(), any(Object[].class));
        assertThatThrownBy(() -> r.accept(record("exiwave.message.created.push-dispatch.retry", 2), new IllegalStateException("x")))
                .isInstanceOf(org.springframework.dao.DataAccessException.class); // → offset not committed → redelivered, never lost
    }

    private static String contains(String s) { return org.mockito.ArgumentMatchers.contains(s); }
}
