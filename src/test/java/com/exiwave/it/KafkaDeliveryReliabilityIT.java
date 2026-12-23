package com.exiwave.it;

import com.exiwave.common.events.DomainEvents;
import com.exiwave.messaging.kafka.DeliveryTopics;
import com.exiwave.messaging.kafka.MessageEvent;
import com.exiwave.messaging.kafka.MessageEventConsumers;
import com.exiwave.messaging.kafka.MessageOutboxRelay;
import com.fasterxml.jackson.databind.JsonNode;
import org.apache.kafka.clients.consumer.Consumer;
import org.apache.kafka.clients.consumer.ConsumerConfig;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.kafka.core.DefaultKafkaConsumerFactory;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.kafka.test.EmbeddedKafkaBroker;
import org.springframework.kafka.test.context.EmbeddedKafka;
import org.springframework.kafka.test.utils.KafkaTestUtils;
import org.springframework.test.context.TestPropertySource;

import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.BooleanSupplier;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * 23 Dec (owner: "prove no message is lost or duplicated"): the message delivery path end to end against a REAL
 * Kafka broker (in-process KRaft) and the real database:
 * outbox written with the message → relay → idempotent consumers with manual commit → retry topic → dead-letter.
 *
 * Scenarios: broker down, consumer crash mid-process, duplicate publish, malformed event, a consumer that keeps
 * failing, an offline user, gap repair by sequence number, concurrent sends to one chat.
 */
@EmbeddedKafka(kraft = true, partitions = 3, topics = {
        "exiwave.message.created", "exiwave.message.receipt",
        "exiwave.message.created.push-dispatch.retry", "exiwave.message.created.realtime-fanout.retry",
        "exiwave.message.created.dlq"})
@TestPropertySource(properties = {
        "exiwave.kafka.enabled=true",
        "exiwave.kafka.bootstrap-servers=${spring.embedded.kafka.brokers}",
        "exiwave.kafka.security=plaintext",
        "exiwave.kafka.replication-factor=1",
        "exiwave.kafka.retry-delays=PT0.3S,PT0.3S"})
@Import(KafkaDeliveryReliabilityIT.Frames.class)
class KafkaDeliveryReliabilityIT extends AbstractIT {
    static final String MAIN = "exiwave.message.created";

    @Autowired JdbcTemplate jdbc;
    @Autowired MessageOutboxRelay relay;
    @Autowired MessageEventConsumers consumers;
    @Autowired KafkaTemplate<String, String> kafka;
    @Autowired EmbeddedKafkaBroker broker;

    /** Every "message.new" realtime frame, per device (the inline one from the send + the consumer's re-nudge). */
    @TestConfiguration
    static class Frames {
        static final List<DomainEvents.RealtimeFrame> MESSAGE_NEW = new CopyOnWriteArrayList<>();
        @Bean Object messageNewFrames() {
            return new Object() {
                @EventListener
                void on(DomainEvents.RealtimeFrame f) { if ("message.new".equals(f.type())) MESSAGE_NEW.add(f); }
            };
        }
    }

    @AfterEach
    void restore() {
        consumers.setFaultInjector(null);
        relay.usePublisher(MessageOutboxRelay.kafkaPublisher(kafka));
    }

    // ------------------------------------------------------------------ helpers

    private void contacts(Session a, Session b) throws Exception {
        postJson("/api/v1/contacts", a, Map.of("userId", b.userId())).andReturn();
        postJson("/api/v1/contacts", b, Map.of("userId", a.userId())).andReturn();
    }

    private Session offlineWithPush() throws Exception {
        Session s = signUp();
        putJson("/api/v1/devices/me/push-token", s, Map.of("pushToken", "ExponentPushToken[kr-" + UUID.randomUUID() + "]", "provider", "EXPO")).andExpect(status(200));
        return s;
    }

    private JsonNode send(Session from, Session to, String clientMessageId) throws Exception {
        Map<String, Object> per = new HashMap<>();
        data(getAs("/api/v1/messages/keys/" + to.userId(), from).andExpect(status(200)).andReturn()).get("devices")
                .forEach(d -> per.put(d.get("deviceId").asText(), "c2VhbGVk"));
        return data(postJson("/api/v1/messages/direct", from, Map.of("recipientUserId", to.userId(), "clientMessageId", clientMessageId,
                "contentType", "text", "ciphertext", "ZTJlZQ==", "deviceCiphertexts", per)).andExpect(status(200)).andReturn());
    }

    private JsonNode send(Session from, Session to) throws Exception { return send(from, to, UUID.randomUUID().toString()); }

    private static void await(String what, long ms, BooleanSupplier ok) throws InterruptedException {
        long end = System.currentTimeMillis() + ms;
        while (System.currentTimeMillis() < end) {
            if (ok.getAsBoolean()) return;
            Thread.sleep(100);
        }
        throw new AssertionError("timed out waiting for: " + what);
    }

    private long count(String sql, Object... args) {
        Long n = jdbc.queryForObject(sql, Long.class, args);
        return n == null ? 0 : n;
    }

    private boolean processed(String group, UUID eventId) {
        return count("select count(*) from kafka_processed_event where consumer_group = ? and event_id = ?", group, eventId) == 1;
    }

    /** push_outbox rows for one push of one message to one device (exactly one = no loss, no duplicate notification). */
    private long pushes(String envelopeId, UUID deviceId) {
        return count("select count(*) from push_outbox where dedupe_key = ?", "msg:" + envelopeId + ":" + deviceId + ":" + deviceId);
    }

    private static UUID pushEvent(String envelopeId, UUID deviceId) {
        return MessageEvent.pushEventId("msg:" + envelopeId + ":" + deviceId);
    }

    /** Everything on a topic so far (a fresh consumer group reading from the start). */
    private List<ConsumerRecord<String, String>> readAll(String topic, Duration wait) {
        Map<String, Object> cfg = KafkaTestUtils.consumerProps(broker.getBrokersAsString(), "it-reader-" + UUID.randomUUID(), "false");
        cfg.put(ConsumerConfig.AUTO_OFFSET_RESET_CONFIG, "earliest");
        cfg.put(ConsumerConfig.KEY_DESERIALIZER_CLASS_CONFIG, org.apache.kafka.common.serialization.StringDeserializer.class);
        cfg.put(ConsumerConfig.VALUE_DESERIALIZER_CLASS_CONFIG, org.apache.kafka.common.serialization.StringDeserializer.class);
        List<ConsumerRecord<String, String>> out = new ArrayList<>();
        try (Consumer<String, String> c = new DefaultKafkaConsumerFactory<String, String>(cfg).createConsumer()) {
            c.subscribe(List.of(topic));
            long end = System.currentTimeMillis() + wait.toMillis();
            while (System.currentTimeMillis() < end) c.poll(Duration.ofMillis(300)).forEach(out::add);
        }
        return out;
    }

    private MessageEvent parse(String json) {
        return MessageEvent.parse(this.json, json);
    }

    private String syntheticPush(Session to, String envelopeId, String suffix) {
        String dedupe = "msg:" + envelopeId + ":" + to.deviceId() + suffix;
        return new MessageEvent(1, MessageEvent.pushEventId(dedupe), MessageEvent.PUSH_REQUESTED, UUID.fromString(envelopeId), "c",
                "d:it:" + suffix, 1L, "DIRECT", UUID.randomUUID(), to.userId(), null, "text", Instant.now(),
                new MessageEvent.Push(to.userId(), to.deviceId(), "message.new", dedupe,
                        Map.of("envelopeId", envelopeId, "senderId", UUID.randomUUID().toString(), "conversationType", "DIRECT", "groupId", ""), true, false))
                .toJson(this.json);
    }

    // ------------------------------------------------------------------ scenarios

    @Test
    void endToEnd_outboxRelayConsumers_exactlyOnceEffects_andDuplicatePublishIgnored() throws Exception {
        Session a = signUp(), b = offlineWithPush();
        contacts(a, b);
        JsonNode r1 = send(a, b), r2 = send(a, b), r3 = send(a, b);
        String key = r1.get("conversationKey").asText();
        long s1 = r1.get("convSeq").asLong();
        assertThat(key).startsWith("d:").contains(a.userId().toString()).contains(b.userId().toString());
        assertThat(List.of(r2.get("convSeq").asLong(), r3.get("convSeq").asLong())).containsExactly(s1 + 1, s1 + 2);
        List<String> envs = List.of(r1.get("envelopeId").asText(), r2.get("envelopeId").asText(), r3.get("envelopeId").asText());

        // the outbox rows were committed with the messages, and the relay publishes them
        for (String e : envs) assertThat(count("select count(*) from message_outbox where event_id = ?", UUID.fromString(e))).isEqualTo(1);
        await("published", 15_000, () -> envs.stream().allMatch(e -> count("select count(*) from message_outbox where event_id = ? and state = 'PUBLISHED'", UUID.fromString(e)) == 1));
        await("both consumer groups handled every event", 20_000, () -> envs.stream().allMatch(e ->
                processed(DeliveryTopics.REALTIME_FANOUT, UUID.fromString(e)) && processed(DeliveryTopics.PUSH_DISPATCH, pushEvent(e, b.deviceId()))));
        // one notification per message per device, although the send AND the consumer both enqueued it
        for (String e : envs) assertThat(pushes(e, b.deviceId())).as("push for %s", e).isEqualTo(1);
        // the realtime consumer re-nudged the offline device (send's own frame + the consumer's)
        await("re-nudge", 10_000, () -> Frames.MESSAGE_NEW.stream().filter(f -> f.deviceId().equals(b.deviceId())).count() >= 6);

        // per-conversation order on the topic: same key, ascending convSeq
        List<Long> seqs = readAll(MAIN, Duration.ofSeconds(3)).stream().filter(r -> key.equals(r.key())).map(r -> parse(r.value()))
                .filter(ev -> MessageEvent.MESSAGE_CREATED.equals(ev.type())).map(MessageEvent::convSeq).toList();
        assertThat(seqs).containsExactly(s1, s1 + 1, s1 + 2);

        // duplicate publish: the same three messages' events, twice more, straight onto the topic
        List<String> payloads = jdbc.queryForList("select payload from message_outbox where event_id in (?, ?, ?) or event_id in (?, ?, ?)", String.class,
                UUID.fromString(envs.get(0)), UUID.fromString(envs.get(1)), UUID.fromString(envs.get(2)),
                pushEvent(envs.get(0), b.deviceId()), pushEvent(envs.get(1), b.deviceId()), pushEvent(envs.get(2), b.deviceId()));
        assertThat(payloads).hasSize(6);
        for (int i = 0; i < 2; i++) for (String p : payloads) kafka.send(MAIN, key, p).get(10, TimeUnit.SECONDS);
        // a sentinel on the same key (same partition, so it is consumed after the duplicates)
        String sentinel = syntheticPush(b, envs.get(0), ":sentinel");
        UUID sentinelId = parse(sentinel).eventId();
        kafka.send(MAIN, key, sentinel).get(10, TimeUnit.SECONDS);
        await("sentinel handled", 20_000, () -> processed(DeliveryTopics.PUSH_DISPATCH, sentinelId));
        for (String e : envs) {
            assertThat(pushes(e, b.deviceId())).as("still one push for %s", e).isEqualTo(1);
            assertThat(count("select count(*) from kafka_processed_event where event_id in (?, ?)", UUID.fromString(e), pushEvent(e, b.deviceId()))).isEqualTo(2);
        }
        // and b still gets each message exactly once
        JsonNode synced = data(getAs("/api/v1/messages/sync?limit=200", b).andExpect(status(200)).andReturn()).get("envelopes");
        List<String> got = new ArrayList<>();
        synced.forEach(e -> got.add(e.get("envelopeId").asText()));
        assertThat(got).containsExactlyElementsOf(envs);
    }

    @Test
    void brokerDown_messagesStillDelivered_eventsKeptAndPublishedInOrderOnceItIsBack() throws Exception {
        Session a = signUp(), b = offlineWithPush();
        contacts(a, b);
        relay.usePublisher((t, k, p, h) -> CompletableFuture.failedFuture(new org.apache.kafka.common.errors.TimeoutException("broker down (test)")));
        JsonNode m1 = send(a, b), m2 = send(a, b);
        UUID e1 = UUID.fromString(m1.get("envelopeId").asText()), e2 = UUID.fromString(m2.get("envelopeId").asText());

        await("relay tried and kept both", 15_000, () -> count("select count(*) from message_outbox where event_id in (?, ?) and state = 'PENDING' and attempts >= 1 and last_error is not null", e1, e2) == 2);
        assertThat(jdbc.queryForObject("select last_error from message_outbox where event_id = ?", String.class, e1)).contains("broker down");
        assertThat(count("select count(*) from message_outbox where event_id in (?, ?) and state = 'PUBLISHED'", e1, e2)).isZero();
        // Kafka being down never touches delivery itself: b gets both messages from the database
        JsonNode synced = data(getAs("/api/v1/messages/sync?limit=200", b).andExpect(status(200)).andReturn()).get("envelopes");
        assertThat(synced).hasSize(2);

        // broker back: rows go out (exactly once each), consumers run, still one push per message
        relay.usePublisher(MessageOutboxRelay.kafkaPublisher(kafka));
        jdbc.update("update message_outbox set next_attempt_at = now() where state = 'PENDING'");
        relay.drain();
        await("published after recovery", 15_000, () -> count("select count(*) from message_outbox where event_id in (?, ?) and state = 'PUBLISHED'", e1, e2) == 2);
        await("consumed after recovery", 20_000, () -> processed(DeliveryTopics.PUSH_DISPATCH, pushEvent(e1.toString(), b.deviceId()))
                && processed(DeliveryTopics.PUSH_DISPATCH, pushEvent(e2.toString(), b.deviceId())));
        assertThat(pushes(e1.toString(), b.deviceId())).isEqualTo(1);
        assertThat(pushes(e2.toString(), b.deviceId())).isEqualTo(1);
        String key = m1.get("conversationKey").asText();
        List<UUID> order = readAll(MAIN, Duration.ofSeconds(3)).stream().filter(r -> key.equals(r.key())).map(r -> parse(r.value()))
                .filter(ev -> MessageEvent.MESSAGE_CREATED.equals(ev.type())).map(MessageEvent::messageId).toList();
        assertThat(order).containsExactly(e1, e2); // the second never overtook the first
    }

    @Test
    void consumerCrashMidProcess_redelivered_handledExactlyOnce() throws Exception {
        Session a = signUp(), b = offlineWithPush();
        contacts(a, b);
        String env = send(a, b).get("envelopeId").asText();
        String ev = syntheticPush(b, env, ":crash");
        MessageEvent parsed = parse(ev);
        AtomicInteger calls = new AtomicInteger();
        // crash only while handling THIS event, and only the first time (after the processed mark + push were written)
        consumers.setFaultInjector(() -> {
            if (!parsed.eventId().toString().equals(org.slf4j.MDC.get("eventId"))) return;
            if (calls.getAndIncrement() == 0) throw new IllegalStateException("crash in the middle (test)");
        });
        kafka.send(MAIN, parsed.conversationId(), ev).get(10, TimeUnit.SECONDS);

        await("handled after the crash", 20_000, () -> processed(DeliveryTopics.PUSH_DISPATCH, parsed.eventId()));
        assertThat(calls.get()).isGreaterThanOrEqualTo(2); // the first try crashed after writing, and was rolled back
        assertThat(count("select count(*) from push_outbox where dedupe_key = ?", parsed.push().dedupeKey() + ":" + b.deviceId())).isEqualTo(1);
        assertThat(count("select count(*) from kafka_processed_event where consumer_group = ? and event_id = ?", DeliveryTopics.PUSH_DISPATCH, parsed.eventId())).isEqualTo(1);
    }

    @Test
    void keepsFailing_retryTopicWithBackoff_thenDeadLetter_neverSilentlyDropped() throws Exception {
        Session a = signUp(), b = offlineWithPush();
        contacts(a, b);
        String env = send(a, b).get("envelopeId").asText();
        String ev = syntheticPush(b, env, ":dead");
        MessageEvent parsed = parse(ev);
        consumers.setFaultInjector(() -> {
            if (parsed.eventId().toString().equals(org.slf4j.MDC.get("eventId"))) throw new IllegalStateException("database unavailable (test)");
        });
        kafka.send(MAIN, parsed.conversationId(), ev).get(10, TimeUnit.SECONDS);

        List<ConsumerRecord<String, String>> dead = new ArrayList<>();
        await("dead-lettered", 30_000, () -> {
            dead.clear();
            readAll(DeliveryTopics.dlq(exiProps), Duration.ofSeconds(1)).stream().filter(r -> r.value().contains(parsed.eventId().toString())).forEach(dead::add);
            return !dead.isEmpty();
        });
        ConsumerRecord<String, String> d = dead.get(0);
        assertThat(header(d, DeliveryTopics.H_GROUP)).isEqualTo(DeliveryTopics.PUSH_DISPATCH);
        assertThat(header(d, DeliveryTopics.H_ATTEMPT)).isEqualTo("2");          // went through both retries first
        assertThat(header(d, DeliveryTopics.H_ERROR)).contains("database unavailable");
        assertThat(d.key()).isEqualTo(parsed.conversationId());
        // it passed through the retry topic on the way
        assertThat(readAll(MAIN + ".push-dispatch.retry", Duration.ofSeconds(2)).stream().filter(r -> r.value().contains(parsed.eventId().toString())).count()).isEqualTo(2);
        assertThat(processed(DeliveryTopics.PUSH_DISPATCH, parsed.eventId())).isFalse();
    }

    @Test
    void malformedEvent_straightToDeadLetter_andTheNextEventStillFlows() throws Exception {
        Session a = signUp(), b = offlineWithPush();
        contacts(a, b);
        String env = send(a, b).get("envelopeId").asText();
        String bad = "{\"schema\":1,\"type\":\"message.created\",\"bad\":" + UUID.randomUUID().toString().hashCode() + "}";
        kafka.send(MAIN, "d:bad", bad).get(10, TimeUnit.SECONDS);
        String good = syntheticPush(b, env, ":after-bad");
        MessageEvent parsed = parse(good);
        kafka.send(MAIN, "d:bad", good).get(10, TimeUnit.SECONDS); // same partition, right behind the bad one
        await("good event handled", 20_000, () -> processed(DeliveryTopics.PUSH_DISPATCH, parsed.eventId()));
        await("bad event dead-lettered", 20_000, () -> readAll(MAIN + ".dlq", Duration.ofSeconds(1)).stream().anyMatch(r -> r.value().equals(bad)
                && header(r, DeliveryTopics.H_ERROR).startsWith("InvalidEventException")));
        assertThat(readAll(MAIN + ".push-dispatch.retry", Duration.ofSeconds(1)).stream().noneMatch(r -> r.value().equals(bad))).isTrue();
    }

    @Test
    void offlineUser_getsEverythingOnReconnect_inOrder_once_andGapsCanBeRefetched() throws Exception {
        Session a = signUp(), b = signUp(), stranger = signUp();
        contacts(a, b);
        String cid = UUID.randomUUID().toString();
        JsonNode first = send(a, b, cid);
        JsonNode again = send(a, b, cid); // the app retried after a timeout: same client id
        assertThat(again.get("duplicate").asBoolean()).isTrue();
        assertThat(again.get("envelopeId").asText()).isEqualTo(first.get("envelopeId").asText());
        assertThat(again.get("convSeq").asLong()).isEqualTo(first.get("convSeq").asLong());
        assertThat(count("select count(*) from message_outbox where event_id = ?", UUID.fromString(first.get("envelopeId").asText()))).isEqualTo(1);
        send(a, b);
        send(a, b);
        String key = first.get("conversationKey").asText();
        long s1 = first.get("convSeq").asLong();

        // b was offline the whole time: on reconnect, everything is there, in order, with consecutive numbers
        JsonNode synced = data(getAs("/api/v1/messages/sync?limit=200", b).andExpect(status(200)).andReturn()).get("envelopes");
        List<Long> seqs = new ArrayList<>();
        synced.forEach(e -> { assertThat(e.get("conversationKey").asText()).isEqualTo(key); seqs.add(e.get("convSeq").asLong()); });
        assertThat(seqs).containsExactly(s1, s1 + 1, s1 + 2);
        // not acknowledged yet → a second sync returns the same (a lost response loses nothing)
        assertThat(data(getAs("/api/v1/messages/sync?limit=200", b).andReturn()).get("envelopes")).hasSize(3);
        List<Map<String, Object>> acks = new ArrayList<>();
        synced.forEach(e -> acks.add(Map.of("envelopeId", e.get("envelopeId").asText(), "state", "PERSISTED")));
        postJson("/api/v1/messages/ack", b, Map.of("acks", acks)).andExpect(status(200));
        assertThat(data(getAs("/api/v1/messages/sync?limit=200", b).andReturn()).get("envelopes")).isEmpty();

        // gap repair: the phone saw s1 and s1+2 but lost s1+1 → resync after s1 gives it back
        JsonNode rs = data(getAs("/api/v1/messages/resync?conversation=" + key + "&afterSeq=" + s1, b).andExpect(status(200)).andReturn());
        List<Long> back = new ArrayList<>();
        rs.get("envelopes").forEach(e -> back.add(e.get("convSeq").asLong()));
        assertThat(back).containsExactly(s1 + 1, s1 + 2);
        assertThat(rs.get("latestSeq").asLong()).isEqualTo(s1 + 2);
        assertThat(rs.get("hasMore").asBoolean()).isFalse();
        // the sender's device: its own sends are listed as its own, not as gaps
        JsonNode mine = data(getAs("/api/v1/messages/resync?conversation=" + key + "&afterSeq=0", a).andExpect(status(200)).andReturn());
        assertThat(mine.get("ownSeqs")).hasSize(3);
        // nobody else can ask about this conversation
        getAs("/api/v1/messages/resync?conversation=" + key + "&afterSeq=0", stranger).andExpect(status(404));
        getAs("/api/v1/messages/resync?conversation=x:bad&afterSeq=0", b).andExpect(status(400));
    }

    @Test
    void concurrentSendsToOneChat_numbered1ToN_noGapsNoDuplicates() throws Exception {
        Session a = signUp(), b = signUp(), c = signUp();
        contacts(a, b);
        contacts(c, b);
        int n = 20;
        ExecutorService pool = Executors.newFixedThreadPool(8);
        try {
            List<Future<JsonNode>> fs = new ArrayList<>();
            for (int i = 0; i < n; i++) fs.add(pool.submit(() -> send(a, b)));
            Set<Long> seqs = new TreeSet<>();
            String key = null;
            for (Future<JsonNode> f : fs) {
                JsonNode r = f.get(60, TimeUnit.SECONDS);
                seqs.add(r.get("convSeq").asLong());
                key = r.get("conversationKey").asText();
            }
            assertThat(seqs).hasSize(n);
            long min = Collections.min(seqs);
            assertThat(Collections.max(seqs) - min).isEqualTo(n - 1); // consecutive
            assertThat(count("select last_seq from conversation_sequence where conversation_key = ?", key)).isEqualTo(Collections.max(seqs));
            // another chat has its own numbers
            assertThat(send(c, b).get("convSeq").asLong()).isEqualTo(1);
        } finally {
            pool.shutdownNow();
        }
    }

    @Autowired com.exiwave.common.config.ExiWaveProperties exiProps;

    private static String header(ConsumerRecord<String, String> r, String name) {
        var h = r.headers().lastHeader(name);
        return h == null ? null : new String(h.value(), StandardCharsets.UTF_8);
    }
}
