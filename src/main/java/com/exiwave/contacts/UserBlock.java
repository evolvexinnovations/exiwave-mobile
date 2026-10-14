package com.exiwave.contacts;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "user_block")
public class UserBlock {
    @Id
    private UUID id;
    @Column(name = "blocker_id", nullable = false)
    private UUID blockerId;
    @Column(name = "blocked_id", nullable = false)
    private UUID blockedId;
    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    protected UserBlock() {}

    public UserBlock(UUID blockerId, UUID blockedId, Instant now) {
        this.id = UUID.randomUUID();
        this.blockerId = blockerId;
        this.blockedId = blockedId;
        this.createdAt = now;
    }

    public UUID getId() { return id; }
    public UUID getBlockerId() { return blockerId; }
    public UUID getBlockedId() { return blockedId; }
    public Instant getCreatedAt() { return createdAt; }
}
