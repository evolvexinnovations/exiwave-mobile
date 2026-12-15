package com.exiwave.messaging.kafka;

import com.exiwave.common.config.ExiWaveProperties;
import com.exiwave.common.events.DomainEvents;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import org.junit.jupiter.api.Test;
import org.springframework.kafka.core.KafkaTemplate;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;

/** 11 Dec: Kafka must never slow down sending a message (it used to block the request thread up to 60 s). */
class KafkaBridgeNonBlockingTest {

    private static DomainEvents.MessageCreated event() {
        return new DomainEvents.MessageCreated(UUID.randomUUID(), "DIRECT", "d:a:b", UUID.randomUUID(), UUID.randomUUID(), null, "text", 1L, Instant.now());
    }

    @SuppressWarnings("unchecked")
    private static KafkaTemplate<String, String> template() { return (KafkaTemplate<String, String>) mock(KafkaTemplate.class); }

    private static ExiWaveProperties props() {
        ExiWaveProperties p = mock(ExiWaveProperties.class, RETURNS_DEEP_STUBS);
        when(p.kafka().topicMessageCreated()).thenReturn("exiwave.message.created");
        return p;
    }

    @Test
    void aSlowClusterNeverHoldsUpTheSender() throws Exception {
        KafkaTemplate<String, String> kafka = template();
        CountDownLatch release = new CountDownLatch(1);
        when(kafka.send(anyString(), anyString(), anyString())).thenAnswer(inv -> { release.await(10, TimeUnit.SECONDS); throw new RuntimeException("Topic not present in metadata"); });
        KafkaPublishHealth health = new KafkaPublishHealth(Clock.systemUTC());
        MessageEventKafkaBridge bridge = new MessageEventKafkaBridge(kafka, props(), new ObjectMapper(), new SimpleMeterRegistry(), health);
        long t0 = System.nanoTime();
        for (int i = 0; i < 50; i++) bridge.onMessageCreated(event());
        long ms = TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - t0);
        release.countDown();
        assertThat(ms).as("50 sends with a hanging cluster").isLessThan(500);
        bridge.stop();
    }

    @Test
    void afterAFailurePublishingPausesThenProbesOnce() {
        Instant[] now = { Instant.parse("2026-12-11T06:00:00Z") };
        Clock clock = new Clock() {
            public ZoneOffset getZone() { return ZoneOffset.UTC; }
            public Clock withZone(java.time.ZoneId z) { return this; }
            public Instant instant() { return now[0]; }
        };
        KafkaPublishHealth h = new KafkaPublishHealth(clock);
        assertThat(h.shouldSkip()).isFalse();
        h.recordFailure("t", new RuntimeException("boom"));
        assertThat(h.shouldSkip()).isTrue();
        now[0] = now[0].plusSeconds(61);
        assertThat(h.shouldSkip()).as("one probe after the pause").isFalse();
        assertThat(h.shouldSkip()).as("others wait for the probe").isTrue();
        h.recordSuccess();
        assertThat(h.shouldSkip()).isFalse();
        assertThat(h.skipped()).isEqualTo(2);
    }

    @Test
    void successfulPublishesAreCounted() throws Exception {
        KafkaTemplate<String, String> kafka = template();
        AtomicInteger sent = new AtomicInteger();
        when(kafka.send(anyString(), anyString(), anyString())).thenAnswer(inv -> { sent.incrementAndGet(); return CompletableFuture.completedFuture(null); });
        SimpleMeterRegistry metrics = new SimpleMeterRegistry();
        MessageEventKafkaBridge bridge = new MessageEventKafkaBridge(kafka, props(), new ObjectMapper(), metrics, new KafkaPublishHealth(Clock.systemUTC()));
        for (int i = 0; i < 5; i++) bridge.onMessageCreated(event());
        for (int i = 0; i < 50 && sent.get() < 5; i++) Thread.sleep(20);
        Thread.sleep(50);
        assertThat(sent.get()).isEqualTo(5);
        assertThat(metrics.counter("exiwave.kafka.published", "topic", "message.created").count()).isEqualTo(5.0);
        verify(kafka, times(5)).send(anyString(), anyString(), any());
        bridge.stop();
    }
}
