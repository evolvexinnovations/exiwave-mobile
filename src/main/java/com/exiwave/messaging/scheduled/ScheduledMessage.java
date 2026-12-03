package com.exiwave.messaging.scheduled;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

/** A chat message to be sent later (3 Dec). {@code requestJson} is the already-encrypted send request. */
@Entity
@Table(name = "scheduled_message")
public class ScheduledMessage {
    public enum Status { SCHEDULED, SENDING, SENT, CANCELLED, FAILED, NEEDS_PHONE }

    @Id private UUID id;
    @Column(name = "sender_id", nullable = false) private UUID senderId;
    @Column(name = "sender_device_id", nullable = false) private UUID senderDeviceId;
    @Column(nullable = false, length = 8) private String kind;
    @Column(name = "target_id", nullable = false) private UUID targetId;
    @Column(name = "client_message_id", nullable = false, length = 64) private String clientMessageId;
    @Column(name = "request_json", nullable = false, columnDefinition = "text") private String requestJson;
    @Column(name = "key_snapshot", nullable = false, columnDefinition = "text") private String keySnapshot = "{}";
    @Column(name = "send_at", nullable = false) private Instant sendAt;
    @Enumerated(EnumType.STRING) @Column(nullable = false, length = 12) private Status status = Status.SCHEDULED;
    @Column(name = "failure_reason", length = 300) private String failureReason;
    @Column(name = "envelope_id") private UUID envelopeId;
    @Column(name = "created_at", nullable = false) private Instant createdAt;
    @Column(name = "updated_at", nullable = false) private Instant updatedAt;
    @Column(name = "sent_at") private Instant sentAt;

    protected ScheduledMessage() {}

    public ScheduledMessage(UUID senderId, UUID senderDeviceId, String kind, UUID targetId, String clientMessageId, String requestJson, Instant sendAt, Instant now) {
        this.id = UUID.randomUUID();
        this.senderId = senderId; this.senderDeviceId = senderDeviceId; this.kind = kind; this.targetId = targetId;
        this.clientMessageId = clientMessageId; this.requestJson = requestJson; this.sendAt = sendAt;
        this.createdAt = now; this.updatedAt = now;
    }

    public UUID getId() { return id; }
    public UUID getSenderId() { return senderId; }
    public UUID getSenderDeviceId() { return senderDeviceId; }
    public String getKind() { return kind; }
    public UUID getTargetId() { return targetId; }
    public String getClientMessageId() { return clientMessageId; }
    public String getRequestJson() { return requestJson; }
    public String getKeySnapshot() { return keySnapshot; }
    public void setKeySnapshot(String json) { this.keySnapshot = json; }
    public Instant getSendAt() { return sendAt; }
    public Status getStatus() { return status; }
    public String getFailureReason() { return failureReason; }
    public UUID getEnvelopeId() { return envelopeId; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getSentAt() { return sentAt; }

    public void claim(Instant now) { this.status = Status.SENDING; this.updatedAt = now; }
    public void sent(UUID envelopeId, Instant now) { this.status = Status.SENT; this.envelopeId = envelopeId; this.sentAt = now; this.failureReason = null; this.updatedAt = now; }
    public void fail(Status status, String reason, Instant now) {
        this.status = status; this.failureReason = reason == null ? null : reason.substring(0, Math.min(reason.length(), 300)); this.updatedAt = now;
    }
    public void cancel(Instant now) { this.status = Status.CANCELLED; this.updatedAt = now; }
    public void reschedule(Instant sendAt, Instant now) { this.sendAt = sendAt; this.status = Status.SCHEDULED; this.failureReason = null; this.updatedAt = now; }
}
