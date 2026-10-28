package com.exiwave.connect.domain;

import com.exiwave.connect.domain.ConnectEnums.NotificationChannel;
import com.exiwave.connect.domain.ConnectEnums.NotificationStatus;
import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

/** A message a workflow sent (or simulated). Unique per (execution, node) so retries never double-send. */
@Entity
@Table(name = "connect_notification")
public class ConnectNotification {
    @Id private UUID id;
    @Column(name = "org_id", nullable = false) private UUID orgId;
    @Enumerated(EnumType.STRING) @Column(name = "channel", nullable = false, length = 12) private NotificationChannel channel;
    @Column(name = "recipient", nullable = false, length = 200) private String recipient;
    @Column(name = "recipient_user_id") private UUID recipientUserId;
    @Column(name = "subject", length = 200) private String subject;
    @Column(name = "body", nullable = false, length = 2000) private String body;
    @Enumerated(EnumType.STRING) @Column(name = "status", nullable = false, length = 16) private NotificationStatus status;
    @Column(name = "detail", length = 300) private String detail;
    @Column(name = "connector_id") private UUID connectorId;
    @Column(name = "execution_id") private UUID executionId;
    @Column(name = "node_id", length = 64) private String nodeId;
    @Column(name = "read_at") private Instant readAt;
    @Column(name = "created_at", nullable = false) private Instant createdAt;

    protected ConnectNotification() {}
    /** New row with a random id; callers set the remaining fields. */
    public static ConnectNotification create() { ConnectNotification e = new ConnectNotification(); e.id = UUID.randomUUID(); return e; }

    public UUID getId() { return id; }
    public UUID getOrgId() { return orgId; }
    public ConnectNotification setOrgId(UUID v) { this.orgId = v; return this; }
    public NotificationChannel getChannel() { return channel; }
    public ConnectNotification setChannel(NotificationChannel v) { this.channel = v; return this; }
    public String getRecipient() { return recipient; }
    public ConnectNotification setRecipient(String v) { this.recipient = v; return this; }
    public UUID getRecipientUserId() { return recipientUserId; }
    public ConnectNotification setRecipientUserId(UUID v) { this.recipientUserId = v; return this; }
    public String getSubject() { return subject; }
    public ConnectNotification setSubject(String v) { this.subject = v; return this; }
    public String getBody() { return body; }
    public ConnectNotification setBody(String v) { this.body = v; return this; }
    public NotificationStatus getStatus() { return status; }
    public ConnectNotification setStatus(NotificationStatus v) { this.status = v; return this; }
    public String getDetail() { return detail; }
    public ConnectNotification setDetail(String v) { this.detail = v; return this; }
    public UUID getConnectorId() { return connectorId; }
    public ConnectNotification setConnectorId(UUID v) { this.connectorId = v; return this; }
    public UUID getExecutionId() { return executionId; }
    public ConnectNotification setExecutionId(UUID v) { this.executionId = v; return this; }
    public String getNodeId() { return nodeId; }
    public ConnectNotification setNodeId(String v) { this.nodeId = v; return this; }
    public Instant getReadAt() { return readAt; }
    public ConnectNotification setReadAt(Instant v) { this.readAt = v; return this; }
    public Instant getCreatedAt() { return createdAt; }
    public ConnectNotification setCreatedAt(Instant v) { this.createdAt = v; return this; }
}
