package com.exiwave.common.audit;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

/**
 * Security-relevant events (sign-in, device revocation, policy change, report filed...).
 * Contains ids and coarse metadata only — never message content, phone numbers or tokens.
 */
@Entity
@Table(name = "audit_event")
public class AuditEvent {
    @Id
    private UUID id;
    @Column(name = "occurred_at", nullable = false)
    private Instant occurredAt;
    @Column(name = "actor_user_id")
    private UUID actorUserId;
    @Column(name = "actor_device_id")
    private UUID actorDeviceId;
    @Column(nullable = false, length = 64)
    private String action;
    @Column(name = "target_type", length = 64)
    private String targetType;
    @Column(name = "target_id", length = 64)
    private String targetId;
    @Column(name = "outcome", nullable = false, length = 16)
    private String outcome;
    @Column(name = "request_id", length = 64)
    private String requestId;
    @Column(name = "metadata", length = 1024)
    private String metadata;
    /** Owning organization for ExiWave Connect events (null for platform / messaging events). */
    @Column(name = "org_id")
    private UUID orgId;

    protected AuditEvent() {}

    public AuditEvent(UUID actorUserId, UUID actorDeviceId, String action, String targetType, String targetId,
                      String outcome, String requestId, String metadata, Instant occurredAt) {
        this.id = UUID.randomUUID();
        this.actorUserId = actorUserId;
        this.actorDeviceId = actorDeviceId;
        this.action = action;
        this.targetType = targetType;
        this.targetId = targetId;
        this.outcome = outcome;
        this.requestId = requestId;
        this.metadata = metadata;
        this.occurredAt = occurredAt;
    }

    public UUID getId() { return id; }
    public Instant getOccurredAt() { return occurredAt; }
    public UUID getActorUserId() { return actorUserId; }
    public String getAction() { return action; }
    public String getTargetType() { return targetType; }
    public String getTargetId() { return targetId; }
    public String getOutcome() { return outcome; }
    public String getMetadata() { return metadata; }
    public UUID getActorDeviceId() { return actorDeviceId; }
    public String getRequestId() { return requestId; }
    public UUID getOrgId() { return orgId; }
    public AuditEvent withOrg(UUID orgId) { this.orgId = orgId; return this; }
}
