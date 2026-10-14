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
        assertThat(d.advance(DeliveryState.READ, now)).isFalse();            // READ is idempotent, not re-applied
        assertThat(d.advance(DeliveryState.PERSISTED, now)).isFalse();       // cannot regress READ → PERSISTED
    }

    @Test
    void advancingToQueuedIsRejected() {
        MessageDelivery d = fresh();
        assertThat(d.advance(DeliveryState.QUEUED, Instant.now())).isFalse(); // QUEUED is never a valid target
        assertThat(d.getState()).isEqualTo(DeliveryState.QUEUED);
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

        MessageDelivery dropped = fresh();
        assertThat(dropped.advance(DeliveryState.DROPPED, Instant.now())).isTrue();
        assertThat(dropped.advance(DeliveryState.READ, Instant.now())).isFalse();   // READ after DROPPED rejected
        assertThat(dropped.getCiphertext()).isNull();
    }

    @Test
    void persistedIsIdempotentAndSetsDeliveredAtWhenSkipped() {
        MessageDelivery d = fresh();
        Instant t0 = Instant.parse("2026-10-14T10:00:00Z");
        assertThat(d.advance(DeliveryState.PERSISTED, t0)).isTrue();   // straight from QUEUED
        assertThat(d.getDeliveredAt()).isEqualTo(t0);                  // back-filled
        assertThat(d.getPersistedAt()).isEqualTo(t0);
        assertThat(d.advance(DeliveryState.PERSISTED, t0.plusSeconds(5))).isFalse();  // already PERSISTED → no-op
    }

    @Test
    void readPreservesEarlierTimestamps() {
        MessageDelivery d = fresh();
        Instant t1 = Instant.parse("2026-10-14T10:00:00Z");
        Instant t2 = Instant.parse("2026-10-14T10:05:00Z");
        Instant t3 = Instant.parse("2026-10-14T10:09:00Z");
        assertThat(d.advance(DeliveryState.DELIVERED, t1)).isTrue();
        assertThat(d.advance(DeliveryState.PERSISTED, t2)).isTrue();
        assertThat(d.advance(DeliveryState.READ, t3)).isTrue();
        assertThat(d.getDeliveredAt()).isEqualTo(t1);                 // not overwritten by READ
        assertThat(d.getPersistedAt()).isEqualTo(t2);                 // not overwritten by READ
        assertThat(d.getReadAt()).isEqualTo(t3);
    }

    @Test
    void deliveredThenReadLeavesDeliveredTimestampIntact() {
        MessageDelivery d = fresh();
        Instant t1 = Instant.parse("2026-10-14T10:00:00Z");
        Instant t2 = Instant.parse("2026-10-14T10:02:00Z");
        assertThat(d.advance(DeliveryState.DELIVERED, t1)).isTrue();
        assertThat(d.advance(DeliveryState.READ, t2)).isTrue();       // skips PERSISTED
        assertThat(d.getDeliveredAt()).isEqualTo(t1);
        assertThat(d.getPersistedAt()).isEqualTo(t2);                 // back-filled at READ time
    }

    @Test
    void gettersExposeConstructorState() {
        UUID env = UUID.randomUUID(), user = UUID.randomUUID(), device = UUID.randomUUID();
        Instant now = Instant.parse("2026-10-14T10:00:00Z");
        Instant exp = now.plusSeconds(60);
        MessageDelivery d = new MessageDelivery(env, user, device, new byte[]{7, 8}, now, exp);
        assertThat(d.getId()).isNotNull();
        assertThat(d.getEnvelopeId()).isEqualTo(env);
        assertThat(d.getRecipientUserId()).isEqualTo(user);
        assertThat(d.getRecipientDeviceId()).isEqualTo(device);
        assertThat(d.getCiphertext()).containsExactly(7, 8);
        assertThat(d.getQueuedAt()).isEqualTo(now);
        assertThat(d.getExpiresAt()).isEqualTo(exp);
        assertThat(d.getState()).isEqualTo(DeliveryState.QUEUED);
        assertThat(d.getDeliveredAt()).isNull();
        assertThat(d.getPersistedAt()).isNull();
        assertThat(d.getReadAt()).isNull();
    }
}
