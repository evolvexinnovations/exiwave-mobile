package com.exiwave.messaging.historysync;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "history_sync")
public class HistorySync {
    public enum State { UPLOADING, READY }
    @Id private UUID id;
    @Column(name = "user_id", nullable = false) private UUID userId;
    @Column(name = "from_device_id", nullable = false) private UUID fromDeviceId;
    @Column(name = "to_device_id", nullable = false) private UUID toDeviceId;
    @Column(name = "sealed_key", nullable = false, columnDefinition = "text") private String sealedKey;
    @Column(name = "total_chunks", nullable = false) private int totalChunks;
    @Column(name = "total_bytes", nullable = false) private long totalBytes;
    @Enumerated(EnumType.STRING) @Column(name = "state", nullable = false, length = 16) private State state;
    @Column(name = "created_at", nullable = false) private Instant createdAt;
    @Column(name = "expires_at", nullable = false) private Instant expiresAt;

    protected HistorySync() {}
    public HistorySync(UUID userId, UUID fromDeviceId, UUID toDeviceId, String sealedKey, int totalChunks, long totalBytes, Instant now, Instant expiresAt) {
        this.id = UUID.randomUUID(); this.userId = userId; this.fromDeviceId = fromDeviceId; this.toDeviceId = toDeviceId; this.sealedKey = sealedKey;
        this.totalChunks = totalChunks; this.totalBytes = totalBytes; this.state = State.UPLOADING; this.createdAt = now; this.expiresAt = expiresAt;
    }
    public UUID getId() { return id; }
    public UUID getUserId() { return userId; }
    public UUID getFromDeviceId() { return fromDeviceId; }
    public UUID getToDeviceId() { return toDeviceId; }
    public String getSealedKey() { return sealedKey; }
    public int getTotalChunks() { return totalChunks; }
    public long getTotalBytes() { return totalBytes; }
    public State getState() { return state; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getExpiresAt() { return expiresAt; }
    public boolean isExpired(Instant now) { return !expiresAt.isAfter(now); }
    void ready() { this.state = State.READY; }
}
