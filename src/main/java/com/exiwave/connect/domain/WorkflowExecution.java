package com.exiwave.connect.domain;

import com.exiwave.connect.domain.ConnectEnums.ExecutionStatus;
import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

/** One run of a workflow. Claimed by the engine with SKIP LOCKED. */
@Entity
@Table(name = "workflow_execution")
public class WorkflowExecution {
    @Id private UUID id;
    @Column(name = "org_id", nullable = false) private UUID orgId;
    @Column(name = "workflow_id", nullable = false) private UUID workflowId;
    @Column(name = "version_id") private UUID versionId;
    @Column(name = "version_no", nullable = false) private int versionNo;
    @Column(name = "trigger_type", nullable = false, length = 24) private String triggerType;
    @Enumerated(EnumType.STRING) @Column(name = "status", nullable = false, length = 20) private ExecutionStatus status;
    @Column(name = "test_run", nullable = false) private boolean testRun;
    @Column(name = "idempotency_key", length = 100) private String idempotencyKey;
    @Column(name = "input", nullable = false, columnDefinition = "text") private String input;
    @Column(name = "output", columnDefinition = "text") private String output;
    @Column(name = "error_code", length = 48) private String errorCode;
    @Column(name = "error_message", length = 500) private String errorMessage;
    @Column(name = "triggered_by") private UUID triggeredBy;
    @Column(name = "retry_of") private UUID retryOf;
    @Column(name = "cancel_requested", nullable = false) private boolean cancelRequested;
    @Column(name = "created_at", nullable = false) private Instant createdAt;
    @Column(name = "started_at") private Instant startedAt;
    @Column(name = "finished_at") private Instant finishedAt;
    @Column(name = "duration_ms") private Long durationMs;
    @Column(name = "node_count", nullable = false) private int nodeCount;
    @Column(name = "definition", columnDefinition = "text") private String definition;
    @Column(name = "claimed_by", length = 64) private String claimedBy;
    @Column(name = "resume_count", nullable = false) private int resumeCount;
    @Column(name = "checkpoint", columnDefinition = "text") private String checkpoint;
    @Column(name = "resume_at") private Instant resumeAt;

    protected WorkflowExecution() {}
    /** New row with a random id; callers set the remaining fields. */
    public static WorkflowExecution create() { WorkflowExecution e = new WorkflowExecution(); e.id = UUID.randomUUID(); return e; }

    public UUID getId() { return id; }
    public UUID getOrgId() { return orgId; }
    public WorkflowExecution setOrgId(UUID v) { this.orgId = v; return this; }
    public UUID getWorkflowId() { return workflowId; }
    public WorkflowExecution setWorkflowId(UUID v) { this.workflowId = v; return this; }
    public UUID getVersionId() { return versionId; }
    public WorkflowExecution setVersionId(UUID v) { this.versionId = v; return this; }
    public int getVersionNo() { return versionNo; }
    public WorkflowExecution setVersionNo(int v) { this.versionNo = v; return this; }
    public String getTriggerType() { return triggerType; }
    public WorkflowExecution setTriggerType(String v) { this.triggerType = v; return this; }
    public ExecutionStatus getStatus() { return status; }
    public WorkflowExecution setStatus(ExecutionStatus v) { this.status = v; return this; }
    public boolean isTestRun() { return testRun; }
    public WorkflowExecution setTestRun(boolean v) { this.testRun = v; return this; }
    public String getIdempotencyKey() { return idempotencyKey; }
    public WorkflowExecution setIdempotencyKey(String v) { this.idempotencyKey = v; return this; }
    public String getInput() { return input; }
    public WorkflowExecution setInput(String v) { this.input = v; return this; }
    public String getOutput() { return output; }
    public WorkflowExecution setOutput(String v) { this.output = v; return this; }
    public String getErrorCode() { return errorCode; }
    public WorkflowExecution setErrorCode(String v) { this.errorCode = v; return this; }
    public String getErrorMessage() { return errorMessage; }
    public WorkflowExecution setErrorMessage(String v) { this.errorMessage = v; return this; }
    public UUID getTriggeredBy() { return triggeredBy; }
    public WorkflowExecution setTriggeredBy(UUID v) { this.triggeredBy = v; return this; }
    public UUID getRetryOf() { return retryOf; }
    public WorkflowExecution setRetryOf(UUID v) { this.retryOf = v; return this; }
    public boolean isCancelRequested() { return cancelRequested; }
    public WorkflowExecution setCancelRequested(boolean v) { this.cancelRequested = v; return this; }
    public Instant getCreatedAt() { return createdAt; }
    public WorkflowExecution setCreatedAt(Instant v) { this.createdAt = v; return this; }
    public Instant getStartedAt() { return startedAt; }
    public WorkflowExecution setStartedAt(Instant v) { this.startedAt = v; return this; }
    public Instant getFinishedAt() { return finishedAt; }
    public WorkflowExecution setFinishedAt(Instant v) { this.finishedAt = v; return this; }
    public Long getDurationMs() { return durationMs; }
    public WorkflowExecution setDurationMs(Long v) { this.durationMs = v; return this; }
    public int getNodeCount() { return nodeCount; }
    public WorkflowExecution setNodeCount(int v) { this.nodeCount = v; return this; }
    public String getDefinition() { return definition; }
    public WorkflowExecution setDefinition(String v) { this.definition = v; return this; }
    public String getClaimedBy() { return claimedBy; }
    public WorkflowExecution setClaimedBy(String v) { this.claimedBy = v; return this; }
    public int getResumeCount() { return resumeCount; }
    public WorkflowExecution setResumeCount(int v) { this.resumeCount = v; return this; }
    public String getCheckpoint() { return checkpoint; }
    public WorkflowExecution setCheckpoint(String v) { this.checkpoint = v; return this; }
    public Instant getResumeAt() { return resumeAt; }
    public WorkflowExecution setResumeAt(Instant v) { this.resumeAt = v; return this; }
}
