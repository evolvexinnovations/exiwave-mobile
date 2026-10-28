package com.exiwave.connect.domain;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

/** Immutable published snapshot. Executions always run a version (test runs excepted). */
@Entity
@Table(name = "workflow_version")
public class WorkflowVersion {
    @Id private UUID id;
    @Column(name = "workflow_id", nullable = false) private UUID workflowId;
    @Column(name = "org_id", nullable = false) private UUID orgId;
    @Column(name = "version_no", nullable = false) private int versionNo;
    @Column(name = "definition", nullable = false, columnDefinition = "text") private String definition;
    @Column(name = "notes", nullable = false, length = 300) private String notes;
    @Column(name = "published_by") private UUID publishedBy;
    @Column(name = "published_at", nullable = false) private Instant publishedAt;

    protected WorkflowVersion() {}
    /** New row with a random id; callers set the remaining fields. */
    public static WorkflowVersion create() { WorkflowVersion e = new WorkflowVersion(); e.id = UUID.randomUUID(); return e; }

    public UUID getId() { return id; }
    public UUID getWorkflowId() { return workflowId; }
    public WorkflowVersion setWorkflowId(UUID v) { this.workflowId = v; return this; }
    public UUID getOrgId() { return orgId; }
    public WorkflowVersion setOrgId(UUID v) { this.orgId = v; return this; }
    public int getVersionNo() { return versionNo; }
    public WorkflowVersion setVersionNo(int v) { this.versionNo = v; return this; }
    public String getDefinition() { return definition; }
    public WorkflowVersion setDefinition(String v) { this.definition = v; return this; }
    public String getNotes() { return notes; }
    public WorkflowVersion setNotes(String v) { this.notes = v; return this; }
    public UUID getPublishedBy() { return publishedBy; }
    public WorkflowVersion setPublishedBy(UUID v) { this.publishedBy = v; return this; }
    public Instant getPublishedAt() { return publishedAt; }
    public WorkflowVersion setPublishedAt(Instant v) { this.publishedAt = v; return this; }
}
