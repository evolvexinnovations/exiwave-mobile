package com.exiwave.connect.domain;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

/** Request/response diagnostics for one outbound call (no bodies, no query strings, no credentials). */
@Entity
@Table(name = "connector_call")
public class ConnectorCall {
    @Id private UUID id;
    @Column(name = "org_id", nullable = false) private UUID orgId;
    @Column(name = "connector_id", nullable = false) private UUID connectorId;
    @Column(name = "execution_id") private UUID executionId;
    @Column(name = "node_id", length = 64) private String nodeId;
    @Column(name = "purpose", nullable = false, length = 16) private String purpose;
    @Column(name = "method", nullable = false, length = 8) private String method;
    @Column(name = "path", nullable = false, length = 300) private String path;
    @Column(name = "status_code") private Integer statusCode;
    @Column(name = "outcome", nullable = false, length = 16) private String outcome;
    @Column(name = "error", length = 500) private String error;
    @Column(name = "duration_ms", nullable = false) private long durationMs;
    @Column(name = "response_bytes") private Integer responseBytes;
    @Column(name = "created_at", nullable = false) private Instant createdAt;

    protected ConnectorCall() {}
    /** New row with a random id; callers set the remaining fields. */
    public static ConnectorCall create() { ConnectorCall e = new ConnectorCall(); e.id = UUID.randomUUID(); return e; }

    public UUID getId() { return id; }
    public UUID getOrgId() { return orgId; }
    public ConnectorCall setOrgId(UUID v) { this.orgId = v; return this; }
    public UUID getConnectorId() { return connectorId; }
    public ConnectorCall setConnectorId(UUID v) { this.connectorId = v; return this; }
    public UUID getExecutionId() { return executionId; }
    public ConnectorCall setExecutionId(UUID v) { this.executionId = v; return this; }
    public String getNodeId() { return nodeId; }
    public ConnectorCall setNodeId(String v) { this.nodeId = v; return this; }
    public String getPurpose() { return purpose; }
    public ConnectorCall setPurpose(String v) { this.purpose = v; return this; }
    public String getMethod() { return method; }
    public ConnectorCall setMethod(String v) { this.method = v; return this; }
    public String getPath() { return path; }
    public ConnectorCall setPath(String v) { this.path = v; return this; }
    public Integer getStatusCode() { return statusCode; }
    public ConnectorCall setStatusCode(Integer v) { this.statusCode = v; return this; }
    public String getOutcome() { return outcome; }
    public ConnectorCall setOutcome(String v) { this.outcome = v; return this; }
    public String getError() { return error; }
    public ConnectorCall setError(String v) { this.error = v; return this; }
    public long getDurationMs() { return durationMs; }
    public ConnectorCall setDurationMs(long v) { this.durationMs = v; return this; }
    public Integer getResponseBytes() { return responseBytes; }
    public ConnectorCall setResponseBytes(Integer v) { this.responseBytes = v; return this; }
    public Instant getCreatedAt() { return createdAt; }
    public ConnectorCall setCreatedAt(Instant v) { this.createdAt = v; return this; }
}
