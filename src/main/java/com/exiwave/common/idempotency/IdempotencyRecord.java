package com.exiwave.common.idempotency;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "idempotency_record")
public class IdempotencyRecord {
    @Id @Column(name = "key_hash", length = 64) private String keyHash;
    @Column(name = "user_id", nullable = false) private UUID userId;
    @Column(name = "response_status", nullable = false) private int responseStatus;
    @Column(name = "response_body", nullable = false) private String responseBody;
    @Column(name = "created_at", nullable = false) private Instant createdAt;
    @Column(name = "expires_at", nullable = false) private Instant expiresAt;

    protected IdempotencyRecord() {}
    public IdempotencyRecord(String keyHash, UUID userId, int status, String body, Instant now, Instant expiresAt) {
        this.keyHash = keyHash; this.userId = userId; this.responseStatus = status; this.responseBody = body; this.createdAt = now; this.expiresAt = expiresAt;
    }
    public String getKeyHash() { return keyHash; }
    public UUID getUserId() { return userId; }
    public int getResponseStatus() { return responseStatus; }
    public String getResponseBody() { return responseBody; }
    public Instant getExpiresAt() { return expiresAt; }
}
