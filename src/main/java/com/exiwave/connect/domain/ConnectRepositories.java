package com.exiwave.connect.domain;

import com.exiwave.connect.domain.ConnectEnums.*;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

/**
 * Repositories for ExiWave Connect. Organization-owned lookups take {@code orgId} as part of the key
 * ({@code findByIdAndOrgId}) so a guessed id from another tenant can never resolve.
 */
public final class ConnectRepositories {
    private ConnectRepositories() {}

    public interface PlatformAdmins extends JpaRepository<PlatformAdmin, UUID> {}

    public interface Organizations extends JpaRepository<Organization, UUID>, JpaSpecificationExecutor<Organization> {
        boolean existsBySlug(String slug);
        long countByStatus(OrgStatus status);
        @Query("select o.category, count(o) from Organization o where o.status <> com.exiwave.connect.domain.ConnectEnums.OrgStatus.ARCHIVED group by o.category")
        List<Object[]> countByCategory();
        List<Organization> findByIdIn(Collection<UUID> ids);
        long countByCreatedByAndSelfRegisteredTrue(UUID createdBy);
    }

    public interface Members extends JpaRepository<OrgMember, OrgMember.Key> {
        Optional<OrgMember> findByOrgIdAndUserId(UUID orgId, UUID userId);
        List<OrgMember> findByUserIdAndStatus(UUID userId, MemberStatus status);
        Page<OrgMember> findByOrgIdAndStatusOrderByCreatedAt(UUID orgId, MemberStatus status, Pageable pageable);
        List<OrgMember> findByOrgIdAndStatusAndRole(UUID orgId, MemberStatus status, OrgRole role);
        long countByOrgIdAndStatus(UUID orgId, MemberStatus status);
        long countByOrgIdAndStatusAndRole(UUID orgId, MemberStatus status, OrgRole role);
        List<OrgMember> findByUserIdIn(Collection<UUID> userIds);
    }

    public interface Invitations extends JpaRepository<OrgInvitation, UUID> {
        List<OrgInvitation> findByPhoneHashAndStatus(String phoneHash, InvitationStatus status);
        Page<OrgInvitation> findByOrgIdAndStatusOrderByCreatedAtDesc(UUID orgId, InvitationStatus status, Pageable pageable);
        Optional<OrgInvitation> findByIdAndOrgId(UUID id, UUID orgId);
        long countByStatusAndExpiresAtAfter(InvitationStatus status, Instant now);
        long countByOrgIdAndStatusAndExpiresAtAfter(UUID orgId, InvitationStatus status, Instant now);
        @Modifying @Query("update OrgInvitation i set i.status = com.exiwave.connect.domain.ConnectEnums.InvitationStatus.EXPIRED where i.status = com.exiwave.connect.domain.ConnectEnums.InvitationStatus.PENDING and i.expiresAt < :now")
        int expireOlderThan(Instant now);
    }

    public interface Connectors extends JpaRepository<Connector, UUID>, JpaSpecificationExecutor<Connector> {
        Optional<Connector> findByIdAndOrgId(UUID id, UUID orgId);
        List<Connector> findByOrgIdOrderByName(UUID orgId);
        long countByStatus(ConnectorStatus status);
        long countByOrgIdAndStatus(UUID orgId, ConnectorStatus status);
        List<Connector> findTop12ByOrderByUpdatedAtDesc();
    }

    public interface ConnectorCalls extends JpaRepository<ConnectorCall, UUID> {
        Page<ConnectorCall> findByConnectorIdAndOrgIdOrderByCreatedAtDesc(UUID connectorId, UUID orgId, Pageable pageable);
        long countByCreatedAtAfter(Instant after);
        long countByOrgIdAndCreatedAtAfter(UUID orgId, Instant after);
        @Query("select c.connectorId, count(c) from ConnectorCall c where c.createdAt >= :after and c.connectorId in :ids group by c.connectorId")
        List<Object[]> usageSince(Collection<UUID> ids, Instant after);
    }

    public interface Workflows extends JpaRepository<Workflow, UUID>, JpaSpecificationExecutor<Workflow> {
        Optional<Workflow> findByIdAndOrgId(UUID id, UUID orgId);
        Optional<Workflow> findByWebhookToken(String token);
        long countByStatus(WorkflowStatus status);
        long countByOrgIdAndStatus(UUID orgId, WorkflowStatus status);
        @Query(value = "select * from workflow where status = 'PUBLISHED' and next_run_at is not null and next_run_at <= :now order by next_run_at limit :limit for update skip locked", nativeQuery = true)
        List<Workflow> claimDueSchedules(Instant now, int limit);
        List<Workflow> findByIdIn(Collection<UUID> ids);
        /** Published conversation workflows of a business account, oldest first (deterministic routing). */
        List<Workflow> findByBusinessAccountIdAndStatusOrderByCreatedAtAsc(UUID businessAccountId, WorkflowStatus status);
        /** Live workflows whose paid month ends soon (or ended within the grace period) and whose owners weren't told for this period. */
        @Query("select w from Workflow w where w.status = com.exiwave.connect.domain.ConnectEnums.WorkflowStatus.PUBLISHED and w.planExpiresAt > :from and w.planExpiresAt < :to"
                + " and (w.planNotifiedAt is null or (w.planExpiresAt < :now and w.planNotifiedAt < w.planExpiresAt))")
        List<Workflow> planReminderDue(@Param("now") Instant now, @Param("from") Instant from, @Param("to") Instant to, Pageable page);
    }

    public interface Versions extends JpaRepository<WorkflowVersion, UUID> {
        List<WorkflowVersion> findByWorkflowIdAndOrgIdOrderByVersionNoDesc(UUID workflowId, UUID orgId);
        Optional<WorkflowVersion> findByIdAndOrgId(UUID id, UUID orgId);
    }

    public interface Executions extends JpaRepository<WorkflowExecution, UUID>, JpaSpecificationExecutor<WorkflowExecution> {
        Optional<WorkflowExecution> findByIdAndOrgId(UUID id, UUID orgId);
        Optional<WorkflowExecution> findByWorkflowIdAndIdempotencyKey(UUID workflowId, String key);
        long countByOrgIdAndStatusIn(UUID orgId, Collection<ExecutionStatus> statuses);
        long countByStatus(ExecutionStatus status);
        @Query(value = "select id from workflow_execution where status = 'QUEUED' order by created_at limit 1 for update skip locked", nativeQuery = true)
        List<UUID> claimNextQueued();
        /**
         * Oldest queued execution whose time has come ({@code resume_at}) and whose organization is below its share of
         * running executions, so one busy organization cannot hold every worker. SKIP LOCKED: safe across instances.
         */
        @Query(value = "select e.id from workflow_execution e where e.status = 'QUEUED' and (e.resume_at is null or e.resume_at <= :now) "
                + "and (select count(*) from workflow_execution r where r.org_id = e.org_id and r.status = 'RUNNING') < :perOrg "
                + "order by coalesce(e.resume_at, e.created_at) limit 1 for update skip locked", nativeQuery = true)
        List<UUID> claimNextFair(Instant now, int perOrg);
        @Query("select e from WorkflowExecution e where e.status = com.exiwave.connect.domain.ConnectEnums.ExecutionStatus.RUNNING and e.claimedBy is not null and e.claimedBy not in :alive")
        List<WorkflowExecution> findRunningOwnedByOthers(Collection<String> alive);
        /** Serialises starts that share an idempotency key until this transaction ends (simultaneous duplicate deliveries). */
        @Query(value = "select count(*) from (select pg_advisory_xact_lock(hashtextextended(:k, 0))) x", nativeQuery = true)
        long lockIdempotencyKey(String k);
        /** RUNNING → a waiting status, releasing the worker's claim (a cancel requested meanwhile still wins on resume). */
        @Modifying @Query("update WorkflowExecution e set e.status = :status, e.claimedBy = null where e.id = :id and e.status = com.exiwave.connect.domain.ConnectEnums.ExecutionStatus.RUNNING")
        int park(UUID id, ExecutionStatus status);
        /** 23 Dec (Wait step): RUNNING → QUEUED until {@code at}, releasing the worker's claim; the claim query picks it up then. */
        @Modifying @Query("update WorkflowExecution e set e.status = com.exiwave.connect.domain.ConnectEnums.ExecutionStatus.QUEUED, e.resumeAt = :at, e.claimedBy = null where e.id = :id and e.status = com.exiwave.connect.domain.ConnectEnums.ExecutionStatus.RUNNING")
        int sleepUntil(UUID id, java.time.Instant at);
        /** Executions running or due now (runs sleeping in a Wait step don't count against the queue limit). */
        @Query(value = "select count(*) from workflow_execution where org_id = :orgId and (status = 'RUNNING' or (status = 'QUEUED' and (resume_at is null or resume_at <= :now)))", nativeQuery = true)
        long countActiveNow(UUID orgId, java.time.Instant now);
        /** Saves a checkpoint without touching status or the cancel flag (they may change concurrently). */
        @Modifying @Query("update WorkflowExecution e set e.checkpoint = :cp, e.nodeCount = :nodes where e.id = :id")
        int saveCheckpoint(UUID id, String cp, int nodes);
        @Query("select e from WorkflowExecution e where e.status = com.exiwave.connect.domain.ConnectEnums.ExecutionStatus.RUNNING and e.startedAt < :before")
        List<WorkflowExecution> findStuckRunning(Instant before);
        @Query("select min(e.createdAt) from WorkflowExecution e where e.status = com.exiwave.connect.domain.ConnectEnums.ExecutionStatus.QUEUED")
        Instant oldestQueued();
        /** workflowId, total, succeeded, failed, avg duration, last run — real (non-test) executions since {@code after}. */
        @Query("select e.workflowId, count(e), sum(case when e.status = com.exiwave.connect.domain.ConnectEnums.ExecutionStatus.SUCCEEDED then 1 else 0 end), "
                + "sum(case when e.status in (com.exiwave.connect.domain.ConnectEnums.ExecutionStatus.FAILED, com.exiwave.connect.domain.ConnectEnums.ExecutionStatus.TIMED_OUT) then 1 else 0 end), "
                + "avg(e.durationMs), max(e.createdAt) from WorkflowExecution e where e.workflowId in :ids and e.testRun = false and e.createdAt >= :after group by e.workflowId")
        List<Object[]> statsFor(Collection<UUID> ids, Instant after);
    }

    public interface NodeExecutions extends JpaRepository<NodeExecution, UUID> {
        List<NodeExecution> findByExecutionIdOrderBySeq(UUID executionId);
        long countByExecutionId(UUID executionId);
    }

    public interface Services extends JpaRepository<ServiceDefinition, UUID>, JpaSpecificationExecutor<ServiceDefinition> {
        Optional<ServiceDefinition> findByIdAndOrgId(UUID id, UUID orgId);
        long countByStatus(ServiceStatus status);
        List<ServiceDefinition> findByWorkflowId(UUID workflowId);
        List<ServiceDefinition> findByIdIn(Collection<UUID> ids);
    }

    public interface Requests extends JpaRepository<ServiceRequest, UUID>, JpaSpecificationExecutor<ServiceRequest> {
        Optional<ServiceRequest> findByIdAndOrgId(UUID id, UUID orgId);
        Optional<ServiceRequest> findByExecutionId(UUID executionId);
        Page<ServiceRequest> findByApplicantIdOrderByCreatedAtDesc(UUID applicantId, Pageable pageable);
        @Query("select r.serviceId, count(r), sum(case when r.status in (com.exiwave.connect.domain.ConnectEnums.RequestStatus.APPROVED, com.exiwave.connect.domain.ConnectEnums.RequestStatus.COMPLETED) then 1 else 0 end), "
                + "sum(case when r.status in (com.exiwave.connect.domain.ConnectEnums.RequestStatus.FAILED, com.exiwave.connect.domain.ConnectEnums.RequestStatus.REJECTED) then 1 else 0 end) "
                + "from ServiceRequest r where r.createdAt >= :after group by r.serviceId order by count(r) desc")
        List<Object[]> topServices(Instant after, Pageable pageable);
    }

    public interface Tasks extends JpaRepository<ConnectTask, UUID>, JpaSpecificationExecutor<ConnectTask> {
        Optional<ConnectTask> findByIdAndOrgId(UUID id, UUID orgId);
        Optional<ConnectTask> findByExecutionIdAndNodeId(UUID executionId, String nodeId);
        long countByOrgIdAndStatus(UUID orgId, TaskStatus status);
    }

    public interface Notifications extends JpaRepository<ConnectNotification, UUID>, JpaSpecificationExecutor<ConnectNotification> {
        Optional<ConnectNotification> findByExecutionIdAndNodeId(UUID executionId, String nodeId);
        Page<ConnectNotification> findByRecipientUserIdOrderByCreatedAtDesc(UUID userId, Pageable pageable);
        Optional<ConnectNotification> findByIdAndRecipientUserId(UUID id, UUID userId);
        long countByCreatedAtAfter(Instant after);
        long countByCreatedAtBetween(Instant from, Instant to);
        long countByStatusAndCreatedAtBetween(NotificationStatus status, Instant from, Instant to);
    }

    public interface Credentials extends JpaRepository<ApiCredential, UUID>, JpaSpecificationExecutor<ApiCredential> {
        Optional<ApiCredential> findByKeyHash(String keyHash);
        Optional<ApiCredential> findByIdAndOrgId(UUID id, UUID orgId);
        List<ApiCredential> findByOrgIdOrderByCreatedAtDesc(UUID orgId);
        long countByStatus(CredentialStatus status);
    }

    public interface Heartbeats extends JpaRepository<EngineHeartbeat, String> {
        @Query("select h.instanceId from EngineHeartbeat h where h.beatAt > :since")
        List<String> aliveSince(Instant since);
        @Modifying @Query("delete from EngineHeartbeat h where h.beatAt < :before")
        int deleteOlderThan(Instant before);
    }

    public interface BusinessAccounts extends JpaRepository<BusinessAccount, UUID>, JpaSpecificationExecutor<BusinessAccount> {
        List<BusinessAccount> findByOrgIdOrderByDisplayNameAsc(UUID orgId);
        Optional<BusinessAccount> findByIdAndOrgId(UUID id, UUID orgId);
        Optional<BusinessAccount> findByUserId(UUID userId);
        @Query("select b from BusinessAccount b where lower(b.handle) = lower(:handle)")
        Optional<BusinessAccount> findByHandleIgnoreCase(@Param("handle") String handle);
        long countByOrgId(UUID orgId);
        List<BusinessAccount> findByOrgId(UUID orgId);
        Optional<BusinessAccount> findByNameKey(String nameKey);
        List<BusinessAccount> findByNameKeyIsNullOrderByCreatedAtAsc();
        @Query("select b from BusinessAccount b where b.tickStatus = 'VERIFIED' and b.tickExpiresAt < :now")
        List<BusinessAccount> tickExpired(@Param("now") java.time.Instant now, org.springframework.data.domain.Pageable page);
        @Query("select b from BusinessAccount b where b.planExpiresAt > :now and b.planExpiresAt < :soon and b.planNotifiedAt is null")
        List<BusinessAccount> planExpiringSoon(@Param("now") java.time.Instant now, @Param("soon") java.time.Instant soon, org.springframework.data.domain.Pageable page);
        /** Tick subscriptions ending soon, or ended within the grace period, whose owners weren't told for this period. */
        @Query("select b from BusinessAccount b where b.planExpiresAt > :from and b.planExpiresAt < :to"
                + " and (b.planNotifiedAt is null or (b.planExpiresAt < :now and b.planNotifiedAt < b.planExpiresAt))")
        List<BusinessAccount> planReminderDue(@Param("now") Instant now, @Param("from") Instant from, @Param("to") Instant to, Pageable page);
    }

    public interface AgentKeys extends JpaRepository<BusinessAgentKey, BusinessAgentKey.Key> {
        List<BusinessAgentKey> findByBusinessAccountIdOrderByKeyVersionDesc(UUID businessAccountId);
    }

    public interface CatalogItems extends JpaRepository<CatalogItem, UUID>, JpaSpecificationExecutor<CatalogItem> {
        Optional<CatalogItem> findByIdAndOrgId(UUID id, UUID orgId);
        boolean existsByOrgIdAndExternalIdAndIdNot(UUID orgId, String externalId, UUID id);
        long countByOrgId(UUID orgId);
        Optional<CatalogItem> findByOrgIdAndExternalId(UUID orgId, String externalId);
        List<CatalogItem> findBySourceId(UUID sourceId);
        /** Shop page: published goods per category (empty category = "Other"). */
        @org.springframework.data.jpa.repository.Query("select i.category, count(i) from CatalogItem i where i.orgId = :org and i.status = :status and i.type in :types group by i.category order by min(i.displayOrder), i.category")
        List<Object[]> shopCategories(@org.springframework.data.repository.query.Param("org") UUID org,
                                      @org.springframework.data.repository.query.Param("status") com.exiwave.connect.domain.ConnectEnums.CatalogStatus status,
                                      @org.springframework.data.repository.query.Param("types") Collection<com.exiwave.connect.domain.ConnectEnums.CatalogItemType> types);
    }

    public interface CatalogSources extends JpaRepository<CatalogSource, UUID> {
        List<CatalogSource> findByOrgIdOrderByName(UUID orgId);
        Optional<CatalogSource> findByIdAndOrgId(UUID id, UUID orgId);
        long countByOrgId(UUID orgId);
        @Query(value = "select id from catalog_source where status = 'ACTIVE' and next_sync_at is not null and next_sync_at <= :now order by next_sync_at limit 5 for update skip locked", nativeQuery = true)
        List<UUID> claimDue(@Param("now") Instant now);
    }

    public interface Conversations extends JpaRepository<Conversation, UUID>, JpaSpecificationExecutor<Conversation> {
        Optional<Conversation> findByIdAndOrgId(UUID id, UUID orgId);
        @Query("select c from Conversation c where c.businessAccountId = :biz and c.customerUserId = :customer and c.status in "
                + "(com.exiwave.connect.domain.ConnectEnums.ConversationStatus.ACTIVE, com.exiwave.connect.domain.ConnectEnums.ConversationStatus.HANDOFF)")
        Optional<Conversation> findOpen(@Param("biz") UUID businessAccountId, @Param("customer") UUID customerUserId);
        @Query("select c from Conversation c where c.handoffTaskId = :taskId and c.status = com.exiwave.connect.domain.ConnectEnums.ConversationStatus.HANDOFF")
        Optional<Conversation> findHandoffByTask(@Param("taskId") UUID taskId);
        Optional<Conversation> findByExecutionId(UUID executionId);
        @Query("select c.id from Conversation c where c.expiresAt < :now and c.status in "
                + "(com.exiwave.connect.domain.ConnectEnums.ConversationStatus.ACTIVE, com.exiwave.connect.domain.ConnectEnums.ConversationStatus.HANDOFF)")
        List<UUID> findExpired(@Param("now") Instant now, Pageable pageable);
        long countByOrgIdAndStatus(UUID orgId, ConversationStatus status);
        /** Handed-over chats nobody on the team has answered since the handover, not yet reminded. */
        @Query("select c from Conversation c where c.status = com.exiwave.connect.domain.ConnectEnums.ConversationStatus.HANDOFF and c.handoffAt < :before "
                + "and c.handoffRemindedAt is null and (c.lastOutboundAt is null or c.lastOutboundAt <= c.handoffAt)")
        List<Conversation> findUnansweredHandoffs(@Param("before") Instant before, Pageable pageable);
        /** Team chats where the customer was asked "shall we close this chat?" before {@code before} and never answered. */
        @Query("select c.id from Conversation c where c.status = com.exiwave.connect.domain.ConnectEnums.ConversationStatus.HANDOFF and c.endAskedAt < :before")
        List<UUID> findEndAskedBefore(@Param("before") Instant before, Pageable pageable);
    }

    public interface ConversationMessages extends JpaRepository<ConversationMessage, UUID> {
        List<ConversationMessage> findTop200ByConversationIdOrderByCreatedAtDesc(UUID conversationId);
        @Modifying @Query(value = "delete from connect_conversation_message m using connect_conversation c where c.id = m.conversation_id "
                + "and c.status not in ('ACTIVE','HANDOFF') and c.ended_at < :before", nativeQuery = true)
        int purgeClosedBefore(@Param("before") Instant before);
    }

    public interface ChatPhotos extends JpaRepository<ChatPhoto, UUID> {
        Optional<ChatPhoto> findByIdAndConversationId(UUID id, UUID conversationId);
        long countByConversationId(UUID conversationId);
        @Modifying @Query(value = "delete from connect_chat_photo p using connect_conversation c where c.id = p.conversation_id "
                + "and c.status not in ('ACTIVE','HANDOFF') and c.ended_at < :before", nativeQuery = true)
        int purgeClosedBefore(@Param("before") Instant before);
    }

    public interface CustomerLinks extends JpaRepository<CustomerLink, UUID>, JpaSpecificationExecutor<CustomerLink> {
        Optional<CustomerLink> findByIdAndOrgId(UUID id, UUID orgId);
        @Query("select l from CustomerLink l where l.businessAccountId = :biz and l.externalRef = :ref and l.status = 'ACTIVE'")
        Optional<CustomerLink> findActive(@Param("biz") UUID businessAccountId, @Param("ref") String externalRef);
        @Query("select l from CustomerLink l where l.businessAccountId = :biz and l.userId = :user and l.status = 'ACTIVE'")
        List<CustomerLink> findActiveForUser(@Param("biz") UUID businessAccountId, @Param("user") UUID userId);
    }

    public interface SecurityAlerts extends JpaRepository<SecurityAlert, UUID>, JpaSpecificationExecutor<SecurityAlert> {
        Optional<SecurityAlert> findByIdAndOrgId(UUID id, UUID orgId);
        Optional<SecurityAlert> findByExecutionIdAndNodeId(UUID executionId, String nodeId);
        @Query("select a.id from SecurityAlert a where a.status = 'SENT' and a.expiresAt < :now")
        List<UUID> findExpired(@Param("now") Instant now, Pageable pageable);
        @Query("select count(a) from SecurityAlert a where a.userId = :user and a.businessAccountId = :biz and a.createdAt > :since")
        long countRecent(@Param("user") UUID userId, @Param("biz") UUID businessAccountId, @Param("since") Instant since);
    }
}
