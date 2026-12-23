package com.exiwave.connect.domain;

import com.exiwave.connect.domain.ConnectEnums.ConversationStatus;
import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

/** One customer's chat with one business account, pinned to the workflow version it started on. */
@Entity
@Table(name = "connect_conversation")
public class Conversation {
    @Id private UUID id;
    @Column(name = "org_id", nullable = false) private UUID orgId;
    @Column(name = "business_account_id", nullable = false) private UUID businessAccountId;
    @Column(name = "customer_user_id", nullable = false) private UUID customerUserId;
    @Column(name = "workflow_id", nullable = false) private UUID workflowId;
    @Column(name = "version_id", nullable = false) private UUID versionId;
    @Column(name = "version_no", nullable = false) private int versionNo;
    @Column(name = "execution_id", nullable = false) private UUID executionId;
    @Enumerated(EnumType.STRING) @Column(name = "status", nullable = false, length = 16) private ConversationStatus status;
    @Column(name = "end_reason", length = 24) private String endReason;
    @Column(name = "waiting_node", length = 64) private String waitingNode;
    /** 23 Dec: an outside call of this chat is in progress since (see BusinessChatRuntime). */
    @Column(name = "calling_at") private Instant callingAt;
    @Column(name = "state_enc", columnDefinition = "text") private String stateEnc;
    @Column(name = "turns", nullable = false) private int turns;
    @Column(name = "handoff_task_id") private UUID handoffTaskId;
    @Column(name = "started_at", nullable = false) private Instant startedAt;
    @Column(name = "last_inbound_at", nullable = false) private Instant lastInboundAt;
    @Column(name = "last_outbound_at") private Instant lastOutboundAt;
    @Column(name = "expires_at", nullable = false) private Instant expiresAt;
    @Column(name = "ended_at") private Instant endedAt;
    @Column(name = "handoff_at") private Instant handoffAt;
    @Column(name = "handoff_reminded_at") private Instant handoffRemindedAt;
    /** The team asked the customer whether the chat can be closed (cleared when the customer answers or writes again). */
    @Column(name = "end_asked_at") private Instant endAskedAt;
    /** Team-inbox columns (V72) are written by InboxService; mapped read-only here for list filters. */
    @Column(name = "department_id", insertable = false, updatable = false) private UUID departmentId;
    @Column(name = "assignee_user_id", insertable = false, updatable = false) private UUID assigneeUserId;
    @Version private long version;

    protected Conversation() {}

    public static Conversation create() { Conversation e = new Conversation(); e.id = UUID.randomUUID(); return e; }

    public UUID getId() { return id; }
    public UUID getDepartmentId() { return departmentId; }
    public UUID getAssigneeUserId() { return assigneeUserId; }
    public UUID getOrgId() { return orgId; }
    public Conversation setOrgId(UUID v) { this.orgId = v; return this; }
    public UUID getBusinessAccountId() { return businessAccountId; }
    public Conversation setBusinessAccountId(UUID v) { this.businessAccountId = v; return this; }
    public UUID getCustomerUserId() { return customerUserId; }
    public Conversation setCustomerUserId(UUID v) { this.customerUserId = v; return this; }
    public UUID getWorkflowId() { return workflowId; }
    public Conversation setWorkflowId(UUID v) { this.workflowId = v; return this; }
    public UUID getVersionId() { return versionId; }
    public Conversation setVersionId(UUID v) { this.versionId = v; return this; }
    public int getVersionNo() { return versionNo; }
    public Conversation setVersionNo(int v) { this.versionNo = v; return this; }
    public UUID getExecutionId() { return executionId; }
    public Conversation setExecutionId(UUID v) { this.executionId = v; return this; }
    public ConversationStatus getStatus() { return status; }
    public Conversation setStatus(ConversationStatus v) { this.status = v; return this; }
    public String getEndReason() { return endReason; }
    public Conversation setEndReason(String v) { this.endReason = v; return this; }
    public Instant getCallingAt() { return callingAt; }
    public Conversation setCallingAt(Instant v) { this.callingAt = v; return this; }
    public String getWaitingNode() { return waitingNode; }
    public Conversation setWaitingNode(String v) { this.waitingNode = v; return this; }
    public String getStateEnc() { return stateEnc; }
    public Conversation setStateEnc(String v) { this.stateEnc = v; return this; }
    public int getTurns() { return turns; }
    public Conversation setTurns(int v) { this.turns = v; return this; }
    public UUID getHandoffTaskId() { return handoffTaskId; }
    public Conversation setHandoffTaskId(UUID v) { this.handoffTaskId = v; return this; }
    public Instant getStartedAt() { return startedAt; }
    public Conversation setStartedAt(Instant v) { this.startedAt = v; return this; }
    public Instant getLastInboundAt() { return lastInboundAt; }
    public Conversation setLastInboundAt(Instant v) { this.lastInboundAt = v; return this; }
    public Instant getLastOutboundAt() { return lastOutboundAt; }
    public Conversation setLastOutboundAt(Instant v) { this.lastOutboundAt = v; return this; }
    public Instant getHandoffAt() { return handoffAt; }
    public Conversation setHandoffAt(Instant v) { this.handoffAt = v; return this; }
    public Instant getHandoffRemindedAt() { return handoffRemindedAt; }
    public Conversation setHandoffRemindedAt(Instant v) { this.handoffRemindedAt = v; return this; }
    public Instant getEndAskedAt() { return endAskedAt; }
    public Conversation setEndAskedAt(Instant v) { this.endAskedAt = v; return this; }
    public Instant getExpiresAt() { return expiresAt; }
    public Conversation setExpiresAt(Instant v) { this.expiresAt = v; return this; }
    public Instant getEndedAt() { return endedAt; }
    public Conversation setEndedAt(Instant v) { this.endedAt = v; return this; }
    public long getVersion() { return version; }

    /** Closes the conversation (no-op when already closed). */
    public Conversation close(ConversationStatus to, String reason, Instant now) {
        if (!status.open()) return this;
        this.status = to;
        this.endReason = reason;
        this.endedAt = now;
        this.waitingNode = null;
        this.stateEnc = null;
        this.callingAt = null;
        return this;
    }
}
