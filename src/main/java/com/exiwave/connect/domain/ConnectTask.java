package com.exiwave.connect.domain;

import com.exiwave.connect.domain.ConnectEnums.TaskKind;
import com.exiwave.connect.domain.ConnectEnums.TaskStatus;
import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

/** Human work item created by a workflow: review task or support ticket. */
@Entity
@Table(name = "connect_task")
public class ConnectTask {
    @Id private UUID id;
    @Column(name = "org_id", nullable = false) private UUID orgId;
    @Enumerated(EnumType.STRING) @Column(name = "kind", nullable = false, length = 16) private TaskKind kind;
    @Column(name = "title", nullable = false, length = 200) private String title;
    @Column(name = "details", nullable = false, length = 2000) private String details;
    @Column(name = "priority", nullable = false, length = 8) private String priority;
    @Enumerated(EnumType.STRING) @Column(name = "status", nullable = false, length = 16) private TaskStatus status;
    @Column(name = "resolution", length = 500) private String resolution;
    @Column(name = "execution_id") private UUID executionId;
    @Column(name = "node_id", length = 64) private String nodeId;
    @Column(name = "request_id") private UUID requestId;
    @Column(name = "resolved_by") private UUID resolvedBy;
    @Column(name = "created_at", nullable = false) private Instant createdAt;
    @Column(name = "updated_at", nullable = false) private Instant updatedAt;

    protected ConnectTask() {}
    /** New row with a random id; callers set the remaining fields. */
    public static ConnectTask create() { ConnectTask e = new ConnectTask(); e.id = UUID.randomUUID(); return e; }

    public UUID getId() { return id; }
    public UUID getOrgId() { return orgId; }
    public ConnectTask setOrgId(UUID v) { this.orgId = v; return this; }
    public TaskKind getKind() { return kind; }
    public ConnectTask setKind(TaskKind v) { this.kind = v; return this; }
    public String getTitle() { return title; }
    public ConnectTask setTitle(String v) { this.title = v; return this; }
    public String getDetails() { return details; }
    public ConnectTask setDetails(String v) { this.details = v; return this; }
    public String getPriority() { return priority; }
    public ConnectTask setPriority(String v) { this.priority = v; return this; }
    public TaskStatus getStatus() { return status; }
    public ConnectTask setStatus(TaskStatus v) { this.status = v; return this; }
    public String getResolution() { return resolution; }
    public ConnectTask setResolution(String v) { this.resolution = v; return this; }
    public UUID getExecutionId() { return executionId; }
    public ConnectTask setExecutionId(UUID v) { this.executionId = v; return this; }
    public String getNodeId() { return nodeId; }
    public ConnectTask setNodeId(String v) { this.nodeId = v; return this; }
    public UUID getRequestId() { return requestId; }
    public ConnectTask setRequestId(UUID v) { this.requestId = v; return this; }
    public UUID getResolvedBy() { return resolvedBy; }
    public ConnectTask setResolvedBy(UUID v) { this.resolvedBy = v; return this; }
    public Instant getCreatedAt() { return createdAt; }
    public ConnectTask setCreatedAt(Instant v) { this.createdAt = v; return this; }
    public Instant getUpdatedAt() { return updatedAt; }
    public ConnectTask setUpdatedAt(Instant v) { this.updatedAt = v; return this; }
}
