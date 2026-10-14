package com.exiwave.messaging;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "message_delivery")
public class MessageDelivery {
    @Id
    private UUID id;
    @Column(name = "envelope_id", nullable = false)
    private UUID envelopeId;
    @Column(name = "recipient_user_id", nullable = false)
    private UUID recipientUserId;
    @Column(name = "recipient_device_id", nullable = false)
    private UUID recipientDeviceId;
    @Enumerated(EnumType.STRING) @Column(nullable = false, length = 12)
    private DeliveryState state = DeliveryState.QUEUED;
    @Column
    private byte[] ciphertext;
    @Column(name = "queued_at", nullable = false)
    private Instant queuedAt;
    @Column(name = "delivered_at")
    private Instant deliveredAt;
    @Column(name = "persisted_at")
    private Instant persistedAt;
    @Column(name = "read_at")
    private Instant readAt;
    @Column(name = "expires_at", nullable = false)
    private Instant expiresAt;

    protected MessageDelivery() {}

    public MessageDelivery(UUID envelopeId, UUID recipientUserId, UUID recipientDeviceId, byte[] ciphertext, Instant now, Instant expiresAt) {
        this.id = UUID.randomUUID();
        this.envelopeId = envelopeId;
        this.recipientUserId = recipientUserId;
        this.recipientDeviceId = recipientDeviceId;
        this.ciphertext = ciphertext;
        this.queuedAt = now;
        this.expiresAt = expiresAt;
    }

    public UUID getId() { return id; }
    public UUID getEnvelopeId() { return envelopeId; }
    public UUID getRecipientUserId() { return recipientUserId; }
    public UUID getRecipientDeviceId() { return recipientDeviceId; }
    public DeliveryState getState() { return state; }
    public byte[] getCiphertext() { return ciphertext; }
    public Instant getQueuedAt() { return queuedAt; }
    public Instant getDeliveredAt() { return deliveredAt; }
    public Instant getPersistedAt() { return persistedAt; }
    public Instant getReadAt() { return readAt; }
    public Instant getExpiresAt() { return expiresAt; }

    /** Monotonic transitions only; returns true if the state actually advanced. */
    public boolean advance(DeliveryState target, Instant now) {
        if (state.isTerminal() && target != DeliveryState.READ) return false;
        switch (target) {
            case DELIVERED -> {
                if (state != DeliveryState.QUEUED) return false;
                state = DeliveryState.DELIVERED; deliveredAt = now; return true;
            }
            case PERSISTED -> {
                if (state == DeliveryState.PERSISTED || state == DeliveryState.READ) return false;
                if (deliveredAt == null) deliveredAt = now;
                state = DeliveryState.PERSISTED; persistedAt = now; ciphertext = null; return true;
            }
            case READ -> {
                if (state == DeliveryState.READ || state == DeliveryState.EXPIRED || state == DeliveryState.DROPPED) return false;
                if (deliveredAt == null) deliveredAt = now;
                if (persistedAt == null) persistedAt = now;
                state = DeliveryState.READ; readAt = now; ciphertext = null; return true;
            }
            case EXPIRED, DROPPED -> {
                if (state.isTerminal()) return false;
                state = target; ciphertext = null; return true;
            }
            default -> { return false; }
        }
    }
}
