package com.exiwave.privacy;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "policy_override")
public class PolicyOverride {
    @Id
    private UUID id;
    @Column(name = "user_id", nullable = false)
    private UUID userId;
    @Enumerated(EnumType.STRING) @Column(nullable = false, length = 16)
    private Channel channel;
    @Column(nullable = false, length = 16)
    private String mode;            // OPEN | CLOSED
    @Column(nullable = false)
    private Instant until;
    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    protected PolicyOverride() {}

    public PolicyOverride(UUID userId, Channel channel, String mode, Instant until, Instant now) {
        this.id = UUID.randomUUID();
        this.userId = userId;
        this.channel = channel;
        this.mode = mode;
        this.until = until;
        this.createdAt = now;
    }

    public UUID getId() { return id; }
    public UUID getUserId() { return userId; }
    public Channel getChannel() { return channel; }
    public String getMode() { return mode; }
    public Instant getUntil() { return until; }
    public Instant getCreatedAt() { return createdAt; }
}
