package com.exiwave.connect.web;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.api.PageResponse;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.connect.admin.AnalyticsService;
import com.exiwave.connect.admin.AuditQueryService;
import com.exiwave.connect.catalog.ServiceCatalogService;
import com.exiwave.connect.domain.ConnectEnums.*;
import com.exiwave.connect.engine.ExecutionService;
import com.exiwave.connect.integration.ConnectorService;
import com.exiwave.connect.ops.ApiCredentialService;
import com.exiwave.connect.ops.TaskService;
import com.exiwave.connect.org.MemberService;
import com.exiwave.connect.org.OrganizationService;
import com.exiwave.connect.web.ConnectDtos.*;
import com.exiwave.connect.workflow.NodeType;
import com.exiwave.connect.workflow.WorkflowService;
import com.exiwave.connect.workflow.WorkflowValidator;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.time.Instant;
import java.util.*;

/**
 * ExiWave Connect — organization workspace API. Every route under {@code /orgs/{orgId}} is authorized by
 * {@code ConnectAccess} in the service layer (membership + permission), never by the URL alone.
 */
@RestController
@RequestMapping("/api/v1/connect")
@Tag(name = "ExiWave Connect")
public class ConnectController {
    private final MemberService members;
    private final OrganizationService orgs;
    private final WorkflowService workflows;
    private final ExecutionService executions;
    private final ConnectorService connectors;
    private final ServiceCatalogService catalog;
    private final TaskService tasks;
    private final ApiCredentialService apiKeys;
    private final AnalyticsService analytics;
    private final AuditQueryService auditQuery;

    public ConnectController(MemberService members, OrganizationService orgs, WorkflowService workflows, ExecutionService executions,
                             ConnectorService connectors, ServiceCatalogService catalog, TaskService tasks, ApiCredentialService apiKeys,
                             AnalyticsService analytics, AuditQueryService auditQuery) {
        this.members = members;
        this.orgs = orgs;
        this.workflows = workflows;
        this.executions = executions;
        this.connectors = connectors;
        this.catalog = catalog;
        this.tasks = tasks;
        this.apiKeys = apiKeys;
        this.analytics = analytics;
        this.auditQuery = auditQuery;
    }

    // ---- me / invitations / node catalogue
    @GetMapping("/me") public ApiResponse<ConnectMe> me(@AuthenticationPrincipal AuthenticatedUser me) { return ApiResponse.ok(members.me(me)); }
    @GetMapping("/invitations") public ApiResponse<List<InvitationView>> myInvitations(@AuthenticationPrincipal AuthenticatedUser me) { return ApiResponse.ok(members.myInvitations(me)); }
    @PostMapping("/invitations/{id}/accept") public ApiResponse<MembershipView> accept(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) { return ApiResponse.ok(members.accept(me, id)); }

    @GetMapping("/node-types")
    public ApiResponse<List<Map<String, Object>>> nodeTypes() {
        List<Map<String, Object>> out = new ArrayList<>();
        for (NodeType t : NodeType.values()) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("type", t.name()); m.put("kind", t.kind()); m.put("label", t.label()); m.put("description", t.description());
            m.put("ports", t.ports()); m.put("portField", t.portField()); m.put("waitsForInput", t.waitsForInput()); m.put("fields", t.fields()); m.put("output", t.output()); m.put("failure", t.failure()); m.put("sideEffect", t.sideEffect());
            out.add(m);
        }
        return ApiResponse.ok(out);
    }

    // ---- organization
    @GetMapping("/orgs/{orgId}") public ApiResponse<OrgView> org(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId) { return ApiResponse.ok(orgs.get(me, orgId)); }
    /** 23 Dec: what deleting the organization would stop (owner only). */
    @GetMapping("/orgs/{orgId}/deletion-check") public ApiResponse<ConnectDtos.OrgDeletionCheck> orgDeletionCheck(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId) { return ApiResponse.ok(orgs.deletionCheck(me, orgId)); }
    /** 23 Dec: delete the organization (owner only; name typed; active subscriptions acknowledged). */
    @PostMapping("/orgs/{orgId}/delete") public ApiResponse<Void> deleteOrg(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @Valid @RequestBody ConnectDtos.DeleteOrg req) { orgs.delete(me, orgId, req); return ApiResponse.ok(); }
    @PatchMapping("/orgs/{orgId}") public ApiResponse<OrgView> updateOrg(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @Valid @RequestBody UpdateOrg req) { return ApiResponse.ok(orgs.update(me, orgId, req)); }
    @GetMapping("/orgs/{orgId}/dashboard") public ApiResponse<ConnectDashboard> dashboard(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @RequestParam(required = false) Instant from, @RequestParam(required = false) Instant to) { return ApiResponse.ok(analytics.connect(me, orgId, from, to)); }

    // ---- members
    @GetMapping("/orgs/{orgId}/members") public ApiResponse<PageResponse<MemberView>> members(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "50") int size) { return ApiResponse.ok(members.list(me, orgId, page, size)); }
    @GetMapping("/orgs/{orgId}/invitations") public ApiResponse<List<InvitationView>> invitations(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId) { return ApiResponse.ok(members.pendingInvitations(me, orgId)); }
    @PostMapping("/orgs/{orgId}/invitations") public ApiResponse<InviteResult> invite(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @Valid @RequestBody InviteMember req) { return ApiResponse.ok(members.invite(me, orgId, req)); }
    @DeleteMapping("/orgs/{orgId}/invitations/{id}") public ApiResponse<Void> revokeInvitation(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id) { members.revokeInvitation(me, orgId, id); return ApiResponse.ok(); }
    @PatchMapping("/orgs/{orgId}/members/{userId}") public ApiResponse<MemberView> changeRole(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID userId, @Valid @RequestBody ChangeRole req) { return ApiResponse.ok(members.changeRole(me, orgId, userId, req.role())); }
    @DeleteMapping("/orgs/{orgId}/members/{userId}") public ApiResponse<Void> revokeMember(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID userId) { members.revoke(me, orgId, userId); return ApiResponse.ok(); }

    // ---- workflows
    @GetMapping("/orgs/{orgId}/workflows") public ApiResponse<PageResponse<WorkflowSummary>> workflows(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @RequestParam(required = false) String q, @RequestParam(required = false) WorkflowStatus status, @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "25") int size) { return ApiResponse.ok(workflows.list(me, orgId, q, status, page, size)); }
    @PostMapping("/orgs/{orgId}/workflows") public ApiResponse<WorkflowDetail> createWorkflow(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @Valid @RequestBody CreateWorkflow req) { return ApiResponse.ok(workflows.create(me, orgId, req)); }
    @GetMapping("/orgs/{orgId}/workflows/{id}") public ApiResponse<WorkflowDetail> workflow(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id) { return ApiResponse.ok(workflows.get(me, orgId, id)); }
    @PutMapping("/orgs/{orgId}/workflows/{id}/draft") public ApiResponse<WorkflowDetail> saveDraft(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id, @Valid @RequestBody SaveDraft req) { return ApiResponse.ok(workflows.saveDraft(me, orgId, id, req)); }
    @PostMapping("/orgs/{orgId}/workflows/{id}/validate") public ApiResponse<WorkflowValidator.Result> validate(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id) { return ApiResponse.ok(workflows.validate(me, orgId, id)); }
    @PostMapping("/orgs/{orgId}/workflows/{id}/submit") public ApiResponse<WorkflowDetail> submit(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id) { return ApiResponse.ok(workflows.submitForApproval(me, orgId, id)); }
    @PostMapping("/orgs/{orgId}/workflows/{id}/publish") public ApiResponse<WorkflowDetail> publish(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id, @Valid @RequestBody(required = false) PublishRequest req) { return ApiResponse.ok(workflows.publish(me, orgId, id, req)); }
    @PostMapping("/orgs/{orgId}/workflows/{id}/disable") public ApiResponse<WorkflowDetail> disable(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id) { return ApiResponse.ok(workflows.setEnabled(me, orgId, id, false)); }
    @PostMapping("/orgs/{orgId}/workflows/{id}/enable") public ApiResponse<WorkflowDetail> enable(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id) { return ApiResponse.ok(workflows.setEnabled(me, orgId, id, true)); }
    @PostMapping("/orgs/{orgId}/workflows/{id}/duplicate") public ApiResponse<WorkflowDetail> duplicate(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id) { return ApiResponse.ok(workflows.duplicate(me, orgId, id)); }
    @DeleteMapping("/orgs/{orgId}/workflows/{id}") public ApiResponse<Void> archive(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id) { workflows.archive(me, orgId, id); return ApiResponse.ok(); }
    @GetMapping("/orgs/{orgId}/workflows/{id}/versions") public ApiResponse<List<VersionView>> versions(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id) { return ApiResponse.ok(workflows.versions(me, orgId, id)); }
    @GetMapping("/orgs/{orgId}/workflows/{id}/versions/{versionId}") public ApiResponse<VersionDetail> version(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id, @PathVariable UUID versionId) { return ApiResponse.ok(workflows.version(me, orgId, id, versionId)); }
    @PostMapping("/orgs/{orgId}/workflows/{id}/versions/{versionId}/rollback") public ApiResponse<WorkflowDetail> rollback(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id, @PathVariable UUID versionId) { return ApiResponse.ok(workflows.rollback(me, orgId, id, versionId)); }
    @PostMapping("/orgs/{orgId}/workflows/{id}/versions/{versionId}/restore") public ApiResponse<WorkflowDetail> restore(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id, @PathVariable UUID versionId) { return ApiResponse.ok(workflows.restoreVersion(me, orgId, id, versionId)); }
    @PostMapping("/orgs/{orgId}/workflows/{id}/webhook/reveal") public ApiResponse<WebhookSecret> revealWebhook(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id) { return ApiResponse.ok(workflows.webhookSecret(me, orgId, id, false)); }
    @PostMapping("/orgs/{orgId}/workflows/{id}/webhook/rotate") public ApiResponse<WebhookSecret> rotateWebhook(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id) { return ApiResponse.ok(workflows.webhookSecret(me, orgId, id, true)); }
    @PostMapping("/orgs/{orgId}/workflows/{id}/runs") public ApiResponse<ExecutionView> run(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id, @Valid @RequestBody(required = false) RunRequest req) { return ApiResponse.ok(executions.run(me, orgId, id, req)); }
    @PostMapping("/orgs/{orgId}/workflows/{id}/test") public ApiResponse<ExecutionView> test(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id, @Valid @RequestBody(required = false) RunRequest req) { return ApiResponse.ok(executions.test(me, orgId, id, req)); }

    // ---- executions
    @GetMapping("/orgs/{orgId}/executions")
    public ApiResponse<PageResponse<ExecutionView>> executions(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @RequestParam(required = false) UUID workflowId,
                                                               @RequestParam(required = false) ExecutionStatus status, @RequestParam(required = false) Instant from, @RequestParam(required = false) Instant to,
                                                               @RequestParam(required = false) String trigger, @RequestParam(defaultValue = "false") boolean includeTests,
                                                               @RequestParam(defaultValue = "false") boolean attention,
                                                               @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "25") int size) {
        return ApiResponse.ok(executions.list(me, orgId, new ExecutionService.Filter(workflowId, status, from, to, trigger, includeTests, attention ? Boolean.TRUE : null), page, size));
    }
    @GetMapping(value = "/orgs/{orgId}/executions/export", produces = "text/csv")
    public ResponseEntity<String> export(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @RequestParam(required = false) UUID workflowId,
                                         @RequestParam(required = false) ExecutionStatus status, @RequestParam(required = false) Instant from, @RequestParam(required = false) Instant to) {
        String csv = executions.exportCsv(me, orgId, new ExecutionService.Filter(workflowId, status, from, to, null, false));
        return ResponseEntity.ok().header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"executions.csv\"").contentType(MediaType.parseMediaType("text/csv")).body(csv);
    }
    @GetMapping("/orgs/{orgId}/executions/{id}") public ApiResponse<ExecutionDetail> execution(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id) { return ApiResponse.ok(executions.get(me, orgId, id)); }
    @PostMapping("/orgs/{orgId}/executions/{id}/retry") public ApiResponse<ExecutionView> retry(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id) { return ApiResponse.ok(executions.retry(me, orgId, id)); }
    @PostMapping("/orgs/{orgId}/executions/{id}/resume") public ApiResponse<ExecutionView> resume(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id) { return ApiResponse.ok(executions.resume(me, orgId, id)); }
    @PostMapping("/orgs/{orgId}/executions/{id}/cancel") public ApiResponse<ExecutionView> cancel(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id) { return ApiResponse.ok(executions.cancel(me, orgId, id)); }

    // ---- connectors
    @GetMapping("/orgs/{orgId}/connectors") public ApiResponse<List<ConnectorView>> connectors(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId) { return ApiResponse.ok(connectors.list(me, orgId)); }
    @PostMapping("/orgs/{orgId}/connectors") public ApiResponse<ConnectorView> createConnector(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @Valid @RequestBody SaveConnector req) { return ApiResponse.ok(connectors.create(me, orgId, req)); }
    @GetMapping("/orgs/{orgId}/connectors/{id}") public ApiResponse<ConnectorView> connector(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id) { return ApiResponse.ok(connectors.get(me, orgId, id)); }
    @PutMapping("/orgs/{orgId}/connectors/{id}") public ApiResponse<ConnectorView> updateConnector(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id, @Valid @RequestBody SaveConnector req) { return ApiResponse.ok(connectors.update(me, orgId, id, req)); }
    @PostMapping("/orgs/{orgId}/connectors/{id}/test") public ApiResponse<TestResult> testConnector(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id) { return ApiResponse.ok(connectors.test(me, orgId, id)); }
    @PostMapping("/orgs/{orgId}/connectors/{id}/disable") public ApiResponse<ConnectorView> disableConnector(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id) { return ApiResponse.ok(connectors.setEnabled(me, orgId, id, false)); }
    @PostMapping("/orgs/{orgId}/connectors/{id}/enable") public ApiResponse<ConnectorView> enableConnector(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id) { return ApiResponse.ok(connectors.setEnabled(me, orgId, id, true)); }
    @GetMapping("/orgs/{orgId}/connectors/{id}/calls") public ApiResponse<PageResponse<ConnectorCallView>> connectorCalls(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id, @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "25") int size) { return ApiResponse.ok(connectors.calls(me, orgId, id, page, size)); }

    // ---- services + requests
    @GetMapping("/orgs/{orgId}/services") public ApiResponse<List<ServiceView>> services(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @RequestParam(required = false) String q, @RequestParam(required = false) ServiceCategory category, @RequestParam(required = false) ServiceStatus status) { return ApiResponse.ok(catalog.list(me, orgId, q, category, status)); }
    @PostMapping("/orgs/{orgId}/services") public ApiResponse<ServiceView> createService(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @Valid @RequestBody SaveService req) { return ApiResponse.ok(catalog.create(me, orgId, req)); }
    @GetMapping("/orgs/{orgId}/services/{id}") public ApiResponse<ServiceView> service(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id) { return ApiResponse.ok(catalog.get(me, orgId, id)); }
    @PutMapping("/orgs/{orgId}/services/{id}") public ApiResponse<ServiceView> updateService(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id, @Valid @RequestBody SaveService req) { return ApiResponse.ok(catalog.update(me, orgId, id, req)); }
    @PostMapping("/orgs/{orgId}/services/{id}/activate") public ApiResponse<ServiceView> activate(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id) { return ApiResponse.ok(catalog.setActive(me, orgId, id, true)); }
    @PostMapping("/orgs/{orgId}/services/{id}/deactivate") public ApiResponse<ServiceView> deactivate(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id) { return ApiResponse.ok(catalog.setActive(me, orgId, id, false)); }
    @GetMapping("/orgs/{orgId}/requests") public ApiResponse<PageResponse<RequestView>> requests(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @RequestParam(required = false) UUID serviceId, @RequestParam(required = false) RequestStatus status, @RequestParam(required = false) String q, @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "25") int size) { return ApiResponse.ok(catalog.requests(me, orgId, serviceId, status, q, page, size)); }

    // ---- tasks / notifications / api keys / audit
    @GetMapping("/orgs/{orgId}/tasks") public ApiResponse<PageResponse<TaskView>> tasks(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @RequestParam(required = false) TaskStatus status, @RequestParam(required = false) TaskKind kind, @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "25") int size) { return ApiResponse.ok(tasks.list(me, orgId, status, kind, page, size)); }
    @PostMapping("/orgs/{orgId}/tasks/{id}/resolve") public ApiResponse<TaskView> resolve(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id, @Valid @RequestBody ResolveTask req) { return ApiResponse.ok(tasks.resolve(me, orgId, id, req)); }
    @GetMapping("/orgs/{orgId}/notifications") public ApiResponse<PageResponse<NotificationView>> notifications(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @RequestParam(required = false) NotificationChannel channel, @RequestParam(required = false) NotificationStatus status, @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "25") int size) { return ApiResponse.ok(tasks.notifications(me, orgId, channel, status, page, size)); }
    @GetMapping("/orgs/{orgId}/api-keys") public ApiResponse<List<ApiKeyView>> apiKeys(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId) { return ApiResponse.ok(apiKeys.list(me, orgId)); }
    @PostMapping("/orgs/{orgId}/api-keys") public ApiResponse<ApiKeyCreated> createKey(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @Valid @RequestBody CreateApiKey req) { return ApiResponse.ok(apiKeys.create(me, orgId, req)); }
    @PostMapping("/orgs/{orgId}/api-keys/{id}/rotate") public ApiResponse<ApiKeyCreated> rotateKey(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id) { return ApiResponse.ok(apiKeys.rotate(me, orgId, id)); }
    @PostMapping("/orgs/{orgId}/api-keys/{id}/revoke") public ApiResponse<ApiKeyView> revokeKey(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id) { return ApiResponse.ok(apiKeys.revoke(me, orgId, id)); }
    @GetMapping("/orgs/{orgId}/audit")
    public ApiResponse<PageResponse<AuditView>> audit(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @RequestParam(required = false) String action, @RequestParam(required = false) String outcome,
                                                      @RequestParam(required = false) Instant from, @RequestParam(required = false) Instant to, @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "50") int size) {
        return ApiResponse.ok(auditQuery.org(me, orgId, new AuditQueryService.Filter(orgId, action, outcome, null, from, to, false), page, size));
    }

    // ---- citizen side (any signed-in ExiWave user)
    @GetMapping("/public-services") public ApiResponse<List<ServiceView>> publicServices(@AuthenticationPrincipal AuthenticatedUser me, @RequestParam(required = false) ServiceCategory category) { return ApiResponse.ok(catalog.publicCatalog(me, category)); }
    @PostMapping("/public-services/{id}/requests") public ApiResponse<RequestView> submit(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id, @Valid @RequestBody SubmitRequest req) { return ApiResponse.ok(catalog.submit(me, id, req)); }
    @GetMapping("/my-requests") public ApiResponse<PageResponse<RequestView>> myRequests(@AuthenticationPrincipal AuthenticatedUser me, @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "25") int size) { return ApiResponse.ok(catalog.myRequests(me, page, size)); }
    @GetMapping("/my-requests/{id}") public ApiResponse<RequestView> myRequest(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) { return ApiResponse.ok(catalog.myRequest(me, id)); }
    @GetMapping("/inbox") public ApiResponse<PageResponse<NotificationView>> inbox(@AuthenticationPrincipal AuthenticatedUser me, @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "25") int size) { return ApiResponse.ok(tasks.inbox(me, page, size)); }
    @PostMapping("/inbox/{id}/read") public ApiResponse<Void> read(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) { tasks.markRead(me, id); return ApiResponse.ok(); }
}
