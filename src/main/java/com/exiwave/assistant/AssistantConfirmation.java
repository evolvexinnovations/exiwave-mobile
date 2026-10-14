package com.exiwave.assistant;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

/** A planned action waiting for the user's explicit confirmation (e.g. placing a call). */
@Entity
@Table(name = "assistant_confirmation")
public class AssistantConfirmation {
    @Id private UUID id;
    @Column(name = "user_id", nullable = false) private UUID userId;
    @Column(name = "action_type", nullable = false, length = 32) private String actionType;
    @Column(nullable = false, length = 2048) private String payload;
    @Column(name = "expires_at", nullable = false) private Instant expiresAt;
    @Column(name = "consumed_at") private Instant consumedAt;
    @Column(name = "created_at", nullable = false) private Instant createdAt;

    protected AssistantConfirmation() {}
    public AssistantConfirmation(UUID userId, String actionType, String payload, Instant now, Instant expiresAt) {
        this.id = UUID.randomUUID(); this.userId = userId; this.actionType = actionType; this.payload = payload; this.createdAt = now; this.expiresAt = expiresAt;
    }
    public UUID getId() { return id; }
    public UUID getUserId() { return userId; }
    public String getActionType() { return actionType; }
    public String getPayload() { return payload; }
    public boolean isUsable(Instant now) { return consumedAt == null && expiresAt.isAfter(now); }
    public void consume(Instant now) { this.consumedAt = now; }
}
