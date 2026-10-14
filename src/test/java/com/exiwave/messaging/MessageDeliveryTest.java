package com.exiwave.messaging;

import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

class MessageDeliveryTest {
    private static MessageDelivery fresh() {
        return new MessageDelivery(UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(), new byte[]{1}, Instant.now(), Instant.now().plusSeconds(60));
    }

    @Test
    void happyPathIsMonotonic() {
        MessageDelivery d = fresh();
        Instant now = Instant.now();
        assertThat(d.advance(DeliveryState.DELIVERED, now)).isTrue();
        assertThat(d.advance(DeliveryState.DELIVERED, now)).isFalse();        // duplicate ack is a no-op
        assertThat(d.advance(DeliveryState.PERSISTED, now)).isTrue();
        assertThat(d.getCiphertext()).isNull();                                // server copy dropped once durable on device
        assertThat(d.advance(DeliveryState.DELIVERED, now)).isFalse();        // cannot go backwards
        assertThat(d.advance(DeliveryState.READ, now)).isTrue();
        assertThat(d.advance(DeliveryState.EXPIRED, now)).isFalse();          // terminal
    }

    @Test
    void skipAheadFillsIntermediateTimestamps() {
        MessageDelivery d = fresh();
        assertThat(d.advance(DeliveryState.READ, Instant.now())).isTrue();
        assertThat(d.getDeliveredAt()).isNotNull();
        assertThat(d.getPersistedAt()).isNotNull();
    }

    @Test
    void expiredAndDroppedAreTerminal() {
        MessageDelivery d = fresh();
        assertThat(d.advance(DeliveryState.EXPIRED, Instant.now())).isTrue();
        assertThat(d.advance(DeliveryState.PERSISTED, Instant.now())).isFalse();
        assertThat(d.advance(DeliveryState.READ, Instant.now())).isFalse();
        assertThat(d.getState().isTerminal()).isTrue();
    }
}
