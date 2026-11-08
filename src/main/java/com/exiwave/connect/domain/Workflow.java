package com.exiwave.connect.domain;

import com.exiwave.connect.domain.ConnectEnums.WorkflowStatus;
import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

/** A workflow: an editable draft definition plus a pointer to its current published version. */
@Entity
@Table(name = "workflow")
public class Workflow {
    @Id private UUID id;
    @Column(name = "org_id", nullable = false) private UUID orgId;
    @Column(name = "name", nullable = false, length = 120) private String name;
    @Column(name = "description", nullable = false, length = 500) private String description;
    @Enumerated(EnumType.STRING) @Column(name = "status", nullable = false, length = 20) private WorkflowStatus status;
    @Column(name = "draft_definition", nullable = false, columnDefinition = "text") private String draftDefinition;
    @Column(name = "draft_dirty", nullable = false) private boolean draftDirty;
    @Column(name = "trigger_type", length = 24) private String triggerType;
    @Column(name = "current_version_id") private UUID currentVersionId;
    @Column(name = "current_version_no", nullable = false) private int currentVersionNo;
    @Column(name = "schedule_interval_s") private Integer scheduleIntervalS;
    /** Calendar schedule ({@link com.exiwave.connect.workflow.ScheduleRule#encode()}); null for "every N minutes". */
    @Column(name = "schedule_rule", length = 120) private String scheduleRule;
    @Column(name = "next_run_at") private Instant nextRunAt;
    @Column(name = "webhook_token", length = 64) private String webhookToken;
    @Column(name = "webhook_secret_ct", length = 512) private String webhookSecretCt;
    @Column(name = "owner_id") private UUID ownerId;
    @Column(name = "business_account_id") private UUID businessAccountId;
    /** Pricing v2: this workflow's own paid month and the size band it was paid for. */
    @Column(name = "plan_band", length = 24) private String planBand;
    @Column(name = "plan_expires_at") private Instant planExpiresAt;
    @Column(name = "plan_notified_at") private Instant planNotifiedAt;
    @Column(name = "created_at", nullable = false) private Instant createdAt;
    @Column(name = "updated_at", nullable = false) private Instant updatedAt;
    @Version private long version;

    protected Workflow() {}
    /** New row with a random id; callers set the remaining fields. */
    public static Workflow create() { Workflow e = new Workflow(); e.id = UUID.randomUUID(); return e; }

    public UUID getId() { return id; }
    public UUID getOrgId() { return orgId; }
    public Workflow setOrgId(UUID v) { this.orgId = v; return this; }
    public String getName() { return name; }
    public Workflow setName(String v) { this.name = v; return this; }
    public String getDescription() { return description; }
    public Workflow setDescription(String v) { this.description = v; return this; }
    public WorkflowStatus getStatus() { return status; }
    public Workflow setStatus(WorkflowStatus v) { this.status = v; return this; }
    public String getDraftDefinition() { return draftDefinition; }
    public Workflow setDraftDefinition(String v) { this.draftDefinition = v; return this; }
    public boolean isDraftDirty() { return draftDirty; }
    public Workflow setDraftDirty(boolean v) { this.draftDirty = v; return this; }
    public String getTriggerType() { return triggerType; }
    public Workflow setTriggerType(String v) { this.triggerType = v; return this; }
    public UUID getCurrentVersionId() { return currentVersionId; }
    public Workflow setCurrentVersionId(UUID v) { this.currentVersionId = v; return this; }
    public int getCurrentVersionNo() { return currentVersionNo; }
    public Workflow setCurrentVersionNo(int v) { this.currentVersionNo = v; return this; }
    public Integer getScheduleIntervalS() { return scheduleIntervalS; }
    public Workflow setScheduleIntervalS(Integer v) { this.scheduleIntervalS = v; return this; }
    public String getScheduleRule() { return scheduleRule; }
    public Workflow setScheduleRule(String v) { this.scheduleRule = v; return this; }
    public Instant getNextRunAt() { return nextRunAt; }
    public Workflow setNextRunAt(Instant v) { this.nextRunAt = v; return this; }
    public String getWebhookToken() { return webhookToken; }
    public Workflow setWebhookToken(String v) { this.webhookToken = v; return this; }
    public String getWebhookSecretCt() { return webhookSecretCt; }
    public Workflow setWebhookSecretCt(String v) { this.webhookSecretCt = v; return this; }
    public UUID getOwnerId() { return ownerId; }
    public Workflow setOwnerId(UUID v) { this.ownerId = v; return this; }
    public Instant getCreatedAt() { return createdAt; }
    public Workflow setCreatedAt(Instant v) { this.createdAt = v; return this; }
    public Instant getUpdatedAt() { return updatedAt; }
    public Workflow setUpdatedAt(Instant v) { this.updatedAt = v; return this; }
    public long getVersion() { return version; }
    public UUID getBusinessAccountId() { return businessAccountId; }
    public Workflow setBusinessAccountId(UUID v) { this.businessAccountId = v; return this; }
    public String getPlanBand() { return planBand; }
    public Instant getPlanExpiresAt() { return planExpiresAt; }
    public Instant getPlanNotifiedAt() { return planNotifiedAt; }
    public Workflow setPlan(String band, Instant expiresAt) { this.planBand = band; this.planExpiresAt = expiresAt; this.planNotifiedAt = null; return this; }
    public Workflow setPlanBand(String band) { this.planBand = band; return this; }
    public Workflow setPlanNotifiedAt(Instant v) { this.planNotifiedAt = v; return this; }
}
