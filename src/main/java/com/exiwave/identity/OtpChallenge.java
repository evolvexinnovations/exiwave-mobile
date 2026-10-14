package com.exiwave.identity;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "otp_challenge")
public class OtpChallenge {
    @Id
    private UUID id;
    @Column(name = "phone_hash", nullable = false, length = 64)
    private String phoneHash;
    @Column(name = "code_hash", nullable = false, length = 64)
    private String codeHash;
    @Column(nullable = false, length = 16)
    private String purpose;
    @Column(name = "expires_at", nullable = false)
    private Instant expiresAt;
    @Column(nullable = false)
    private int attempts;
    @Column(name = "consumed_at")
    private Instant consumedAt;
    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    protected OtpChallenge() {}

    public OtpChallenge(String phoneHash, String codeHash, String purpose, Instant createdAt, Instant expiresAt) {
        this.id = UUID.randomUUID();
        this.phoneHash = phoneHash;
        this.codeHash = codeHash;
        this.purpose = purpose;
        this.createdAt = createdAt;
        this.expiresAt = expiresAt;
    }

    public UUID getId() { return id; }
    public String getPhoneHash() { return phoneHash; }
    public String getCodeHash() { return codeHash; }
    public Instant getExpiresAt() { return expiresAt; }
    public int getAttempts() { return attempts; }
    public Instant getConsumedAt() { return consumedAt; }
    public Instant getCreatedAt() { return createdAt; }

    public void recordAttempt() { this.attempts++; }
    public void consume(Instant now) { this.consumedAt = now; }
    public boolean isUsable(Instant now, int maxAttempts) {
        return consumedAt == null && expiresAt.isAfter(now) && attempts < maxAttempts;
    }
}
