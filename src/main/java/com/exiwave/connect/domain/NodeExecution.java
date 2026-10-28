package com.exiwave.connect.domain;

import com.exiwave.connect.domain.ConnectEnums.NodeRunStatus;
import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

/** Per-node result of an execution. */
@Entity
@Table(name = "node_execution")
public class NodeExecution {
    @Id private UUID id;
    @Column(name = "execution_id", nullable = false) private UUID executionId;
    @Column(name = "node_id", nullable = false, length = 64) private String nodeId;
    @Column(name = "node_type", nullable = false, length = 32) private String nodeType;
    @Column(name = "label", length = 120) private String label;
    @Enumerated(EnumType.STRING) @Column(name = "status", nullable = false, length = 16) private NodeRunStatus status;
    @Column(name = "attempts", nullable = false) private int attempts;
    @Column(name = "port", length = 16) private String port;
    @Column(name = "output", columnDefinition = "text") private String output;
    @Column(name = "error", length = 500) private String error;
    @Column(name = "started_at", nullable = false) private Instant startedAt;
    @Column(name = "finished_at", nullable = false) private Instant finishedAt;
    @Column(name = "duration_ms", nullable = false) private long durationMs;
    @Column(name = "seq", nullable = false) private int seq;

    protected NodeExecution() {}
    /** New row with a random id; callers set the remaining fields. */
    public static NodeExecution create() { NodeExecution e = new NodeExecution(); e.id = UUID.randomUUID(); return e; }

    public UUID getId() { return id; }
    public UUID getExecutionId() { return executionId; }
    public NodeExecution setExecutionId(UUID v) { this.executionId = v; return this; }
    public String getNodeId() { return nodeId; }
    public NodeExecution setNodeId(String v) { this.nodeId = v; return this; }
    public String getNodeType() { return nodeType; }
    public NodeExecution setNodeType(String v) { this.nodeType = v; return this; }
    public String getLabel() { return label; }
    public NodeExecution setLabel(String v) { this.label = v; return this; }
    public NodeRunStatus getStatus() { return status; }
    public NodeExecution setStatus(NodeRunStatus v) { this.status = v; return this; }
    public int getAttempts() { return attempts; }
    public NodeExecution setAttempts(int v) { this.attempts = v; return this; }
    public String getPort() { return port; }
    public NodeExecution setPort(String v) { this.port = v; return this; }
    public String getOutput() { return output; }
    public NodeExecution setOutput(String v) { this.output = v; return this; }
    public String getError() { return error; }
    public NodeExecution setError(String v) { this.error = v; return this; }
    public Instant getStartedAt() { return startedAt; }
    public NodeExecution setStartedAt(Instant v) { this.startedAt = v; return this; }
    public Instant getFinishedAt() { return finishedAt; }
    public NodeExecution setFinishedAt(Instant v) { this.finishedAt = v; return this; }
    public long getDurationMs() { return durationMs; }
    public NodeExecution setDurationMs(long v) { this.durationMs = v; return this; }
    public int getSeq() { return seq; }
    public NodeExecution setSeq(int v) { this.seq = v; return this; }
}
