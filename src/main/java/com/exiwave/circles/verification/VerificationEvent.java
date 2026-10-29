package com.exiwave.circles.verification;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

/** One entry in a community's verification history (append-only). */
@Entity
@Table(name = "community_verification_event")
public class VerificationEvent {
    @Id private UUID id;
    @Column(name = "circle_id", nullable = false) private UUID circleId;
    @Column(name = "request_id") private UUID requestId;
    @Column(name = "actor_id") private UUID actorId;
    @Column(nullable = false, length = 32) private String action;
    @Column(name = "from_status", length = 16) private String fromStatus;
    @Column(name = "to_status", length = 16) private String toStatus;
    @Column(length = 24) private String level;
    @Column(length = 16) private String sector;
    @Column(length = 500) private String reason;
    @Column(name = "created_at", nullable = false) private Instant createdAt;

    protected VerificationEvent() {}
    public VerificationEvent(UUID circleId, UUID requestId, UUID actorId, String action, String fromStatus, String toStatus, String level, String sector, String reason, Instant now) {
        this.id = UUID.randomUUID(); this.circleId = circleId; this.requestId = requestId; this.actorId = actorId; this.action = action;
        this.fromStatus = fromStatus; this.toStatus = toStatus; this.level = level; this.sector = sector;
        this.reason = reason == null ? null : (reason.length() > 500 ? reason.substring(0, 500) : reason); this.createdAt = now;
    }
    public UUID getId() { return id; }
    public UUID getCircleId() { return circleId; }
    public UUID getRequestId() { return requestId; }
    public UUID getActorId() { return actorId; }
    public String getAction() { return action; }
    public String getFromStatus() { return fromStatus; }
    public String getToStatus() { return toStatus; }
    public String getLevel() { return level; }
    public String getSector() { return sector; }
    public String getReason() { return reason; }
    public Instant getCreatedAt() { return createdAt; }
}
