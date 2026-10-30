package com.exiwave.connect.domain;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

/** An alert a business sent to a linked customer, and what the customer answered. */
@Entity
@Table(name = "security_alert")
public class SecurityAlert {
    @Id private UUID id;
    @Column(name = "org_id", nullable = false) private UUID orgId;
    @Column(name = "business_account_id", nullable = false) private UUID businessAccountId;
    @Column(name = "link_id") private UUID linkId;
    @Column(name = "user_id") private UUID userId;
    @Column(name = "external_ref", nullable = false, length = 120) private String externalRef;
    @Column(name = "event_ref", length = 120) private String eventRef;
    @Column(nullable = false, length = 8) private String severity;
    @Column(nullable = false, length = 120) private String title;
    @Column(name = "body_enc", columnDefinition = "text") private String bodyEnc;
    @Column(name = "ask_confirmation", nullable = false) private boolean askConfirmation;
    @Column(nullable = false, length = 16) private String status;
    @Column(name = "not_delivered_reason", length = 32) private String notDeliveredReason;
    @Column(name = "response_at") private Instant responseAt;
    @Column(name = "task_id") private UUID taskId;
    @Column(name = "execution_id") private UUID executionId;
    @Column(name = "node_id", length = 64) private String nodeId;
    @Column(name = "created_at", nullable = false) private Instant createdAt;
    @Column(name = "expires_at", nullable = false) private Instant expiresAt;

    protected SecurityAlert() {}

    public static SecurityAlert create() { SecurityAlert a = new SecurityAlert(); a.id = UUID.randomUUID(); return a; }

    public UUID getId() { return id; }
    public UUID getOrgId() { return orgId; }
    public SecurityAlert setOrgId(UUID v) { this.orgId = v; return this; }
    public UUID getBusinessAccountId() { return businessAccountId; }
    public SecurityAlert setBusinessAccountId(UUID v) { this.businessAccountId = v; return this; }
    public UUID getLinkId() { return linkId; }
    public SecurityAlert setLinkId(UUID v) { this.linkId = v; return this; }
    public UUID getUserId() { return userId; }
    public SecurityAlert setUserId(UUID v) { this.userId = v; return this; }
    public String getExternalRef() { return externalRef; }
    public SecurityAlert setExternalRef(String v) { this.externalRef = v; return this; }
    public String getEventRef() { return eventRef; }
    public SecurityAlert setEventRef(String v) { this.eventRef = v; return this; }
    public String getSeverity() { return severity; }
    public SecurityAlert setSeverity(String v) { this.severity = v; return this; }
    public String getTitle() { return title; }
    public SecurityAlert setTitle(String v) { this.title = v; return this; }
    public String getBodyEnc() { return bodyEnc; }
    public SecurityAlert setBodyEnc(String v) { this.bodyEnc = v; return this; }
    public boolean isAskConfirmation() { return askConfirmation; }
    public SecurityAlert setAskConfirmation(boolean v) { this.askConfirmation = v; return this; }
    public String getStatus() { return status; }
    public SecurityAlert setStatus(String v) { this.status = v; return this; }
    public String getNotDeliveredReason() { return notDeliveredReason; }
    public SecurityAlert setNotDeliveredReason(String v) { this.notDeliveredReason = v; return this; }
    public Instant getResponseAt() { return responseAt; }
    public SecurityAlert setResponseAt(Instant v) { this.responseAt = v; return this; }
    public UUID getTaskId() { return taskId; }
    public SecurityAlert setTaskId(UUID v) { this.taskId = v; return this; }
    public UUID getExecutionId() { return executionId; }
    public SecurityAlert setExecutionId(UUID v) { this.executionId = v; return this; }
    public String getNodeId() { return nodeId; }
    public SecurityAlert setNodeId(String v) { this.nodeId = v; return this; }
    public Instant getCreatedAt() { return createdAt; }
    public SecurityAlert setCreatedAt(Instant v) { this.createdAt = v; return this; }
    public Instant getExpiresAt() { return expiresAt; }
    public SecurityAlert setExpiresAt(Instant v) { this.expiresAt = v; return this; }
}
