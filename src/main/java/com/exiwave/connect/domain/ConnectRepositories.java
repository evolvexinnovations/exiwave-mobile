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

    public interface Heartbeats extends JpaRepository<EngineHeartbeat, String> {}

    public interface BusinessAccounts extends JpaRepository<BusinessAccount, UUID>, JpaSpecificationExecutor<BusinessAccount> {
        List<BusinessAccount> findByOrgIdOrderByDisplayNameAsc(UUID orgId);
        Optional<BusinessAccount> findByIdAndOrgId(UUID id, UUID orgId);
        Optional<BusinessAccount> findByUserId(UUID userId);
        @Query("select b from BusinessAccount b where lower(b.handle) = lower(:handle)")
        Optional<BusinessAccount> findByHandleIgnoreCase(@Param("handle") String handle);
        long countByOrgId(UUID orgId);
    }

    public interface AgentKeys extends JpaRepository<BusinessAgentKey, BusinessAgentKey.Key> {
        List<BusinessAgentKey> findByBusinessAccountIdOrderByKeyVersionDesc(UUID businessAccountId);
    }

    public interface CatalogItems extends JpaRepository<CatalogItem, UUID>, JpaSpecificationExecutor<CatalogItem> {
        Optional<CatalogItem> findByIdAndOrgId(UUID id, UUID orgId);
        boolean existsByOrgIdAndExternalIdAndIdNot(UUID orgId, String externalId, UUID id);
        long countByOrgId(UUID orgId);
    }
}
