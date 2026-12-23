package com.exiwave.connect.web;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.api.PageResponse;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.connect.admin.AdminUserService;
import com.exiwave.connect.admin.AnalyticsService;
import com.exiwave.connect.admin.AuditQueryService;
import com.exiwave.connect.catalog.ServiceCatalogService;
import com.exiwave.connect.domain.ConnectEnums.*;
import com.exiwave.connect.domain.ConnectRepositories;
import com.exiwave.connect.engine.ExecutionService;
import com.exiwave.connect.integration.ConnectorService;
import com.exiwave.connect.ops.ApiCredentialService;
import com.exiwave.connect.org.MemberService;
import com.exiwave.connect.org.OrganizationService;
import com.exiwave.connect.web.ConnectDtos.*;
import com.exiwave.connect.workflow.WorkflowService;
import com.exiwave.common.error.ApiException;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.time.Instant;
import java.util.Map;
import java.util.UUID;

/** Admin Console API — every operation requires a platform role (checked in the service layer). */
@RestController
@RequestMapping("/api/v1/admin")
@Tag(name = "ExiWave Admin Console")
public class AdminController {
    private final AnalyticsService analytics;
    private final OrganizationService orgs;
    private final MemberService members;
    private final AdminUserService users;
    private final WorkflowService workflows;
    private final ExecutionService executions;
    private final ConnectorService connectors;
    private final ServiceCatalogService catalog;
    private final ApiCredentialService apiKeys;
    private final AuditQueryService audit;
    private final ConnectRepositories.Organizations orgRepo;
    private final com.exiwave.connect.ops.TaskService tasks;

    public AdminController(AnalyticsService analytics, OrganizationService orgs, MemberService members, AdminUserService users, WorkflowService workflows,
                           ExecutionService executions, ConnectorService connectors, ServiceCatalogService catalog, ApiCredentialService apiKeys,
                           AuditQueryService audit, ConnectRepositories.Organizations orgRepo, com.exiwave.connect.ops.TaskService tasks) {
        this.tasks = tasks;
        this.analytics = analytics;
        this.orgs = orgs;
        this.members = members;
        this.users = users;
        this.workflows = workflows;
        this.executions = executions;
        this.connectors = connectors;
        this.catalog = catalog;
        this.apiKeys = apiKeys;
        this.audit = audit;
        this.orgRepo = orgRepo;
    }

    @GetMapping("/overview") public ApiResponse<AdminOverview> overview(@AuthenticationPrincipal AuthenticatedUser me, @RequestParam(required = false) Instant from, @RequestParam(required = false) Instant to) { return ApiResponse.ok(analytics.overview(me, from, to)); }

    // ---- organizations
    @GetMapping("/organizations") public ApiResponse<PageResponse<OrgView>> orgs(@AuthenticationPrincipal AuthenticatedUser me, @RequestParam(required = false) String q, @RequestParam(required = false) OrgStatus status, @RequestParam(required = false) OrgCategory category, @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "25") int size) { return ApiResponse.ok(orgs.list(me, q, status, category, page, size)); }
    @PostMapping("/organizations") public ApiResponse<OrgView> createOrg(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody CreateOrg req) { return ApiResponse.ok(orgs.create(me, req)); }
    @GetMapping("/organizations/{id}") public ApiResponse<OrgView> org(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) { return ApiResponse.ok(orgs.get(me, id)); }
    @PostMapping("/organizations/{id}/status") public ApiResponse<OrgView> orgStatus(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id, @Valid @RequestBody OrgStatusChange req) { return ApiResponse.ok(orgs.setStatus(me, id, req)); }
    @PostMapping("/organizations/{id}/admins")
    public ApiResponse<InviteResult> assignAdmin(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id, @Valid @RequestBody InviteMember req) {
        var o = orgRepo.findById(id).orElseThrow(() -> ApiException.notFound("Organization"));
        return ApiResponse.ok(members.inviteAsPlatform(me, o, req.phoneNumber(), req.role() == null ? OrgRole.ORG_ADMIN : req.role()));
    }

    // ---- users & roles
    @GetMapping("/users") public ApiResponse<PageResponse<AdminUserView>> users(@AuthenticationPrincipal AuthenticatedUser me, @RequestParam(required = false) String q, @RequestParam(required = false) String state, @RequestParam(required = false) String role, @RequestParam(required = false) UUID orgId, @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "25") int size) { return ApiResponse.ok(users.list(me, q, state, role, orgId, page, size)); }
    @GetMapping("/users/{id}") public ApiResponse<AdminUserView> user(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) { return ApiResponse.ok(users.get(me, id)); }
    @PutMapping("/users/{id}/platform-role") public ApiResponse<AdminUserView> platformRole(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id, @RequestBody GrantPlatformRole req) { return ApiResponse.ok(users.setPlatformRole(me, id, req.role())); }
    @PostMapping("/users/{id}/remove") public ApiResponse<AdminUserView> removeUser(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id, @Valid @RequestBody RemoveUser req) { return ApiResponse.ok(users.remove(me, id, req)); }
    @PostMapping("/users/{id}/delete") public ApiResponse<Void> deleteUser(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id, @Valid @RequestBody DeleteUser req) { users.deleteNow(me, id, req); return ApiResponse.ok(); }
    @PostMapping("/users/{id}/suspension") public ApiResponse<AdminUserView> suspend(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id, @Valid @RequestBody SuspendUser req) { return ApiResponse.ok(users.suspend(me, id, req)); }

    // ---- cross-organization inventories
    @GetMapping("/workflows") public ApiResponse<PageResponse<WorkflowSummary>> workflows(@AuthenticationPrincipal AuthenticatedUser me, @RequestParam(required = false) UUID orgId, @RequestParam(required = false) String q, @RequestParam(required = false) WorkflowStatus status, @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "25") int size) { return ApiResponse.ok(workflows.adminList(me, orgId, q, status, page, size)); }
    @PostMapping("/workflows/{id}/disable") public ApiResponse<WorkflowDetail> disableWorkflow(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id, @RequestBody(required = false) Map<String, String> body) { return ApiResponse.ok(workflows.adminSetEnabled(me, id, false, body == null ? null : body.get("reason"))); }
    @PostMapping("/workflows/{id}/enable") public ApiResponse<WorkflowDetail> enableWorkflow(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) { return ApiResponse.ok(workflows.adminSetEnabled(me, id, true, null)); }
    @GetMapping("/executions")
    public ApiResponse<PageResponse<ExecutionView>> executions(@AuthenticationPrincipal AuthenticatedUser me, @RequestParam(required = false) UUID orgId, @RequestParam(required = false) UUID workflowId, @RequestParam(required = false) ExecutionStatus status,
                                                               @RequestParam(required = false) Instant from, @RequestParam(required = false) Instant to, @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "25") int size) {
        return ApiResponse.ok(executions.adminList(me, orgId, new ExecutionService.Filter(workflowId, status, from, to, null, false), page, size));
    }
    @GetMapping("/connectors") public ApiResponse<PageResponse<ConnectorView>> connectors(@AuthenticationPrincipal AuthenticatedUser me, @RequestParam(required = false) String q, @RequestParam(required = false) ConnectorStatus status, @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "25") int size) { return ApiResponse.ok(connectors.adminList(me, q, status, page, size)); }
    @GetMapping("/services") public ApiResponse<PageResponse<ServiceView>> services(@AuthenticationPrincipal AuthenticatedUser me, @RequestParam(required = false) String q, @RequestParam(required = false) ServiceStatus status, @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "25") int size) { return ApiResponse.ok(catalog.adminList(me, q, status, page, size)); }
    @GetMapping("/api-keys") public ApiResponse<PageResponse<ApiKeyView>> apiKeys(@AuthenticationPrincipal AuthenticatedUser me, @RequestParam(required = false) CredentialStatus status, @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "25") int size) { return ApiResponse.ok(apiKeys.adminList(me, status, page, size)); }
    @PostMapping("/api-keys/{id}/revoke") public ApiResponse<ApiKeyView> revokeKey(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) { return ApiResponse.ok(apiKeys.adminRevoke(me, id)); }

    @GetMapping("/notifications") public ApiResponse<PageResponse<NotificationView>> notifications(@AuthenticationPrincipal AuthenticatedUser me, @RequestParam(required = false) NotificationChannel channel, @RequestParam(required = false) NotificationStatus status, @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "25") int size) { return ApiResponse.ok(tasks.adminNotifications(me, channel, status, page, size)); }

    // ---- audit & security
    @GetMapping("/audit")
    public ApiResponse<PageResponse<AuditView>> audit(@AuthenticationPrincipal AuthenticatedUser me, @RequestParam(required = false) UUID orgId, @RequestParam(required = false) String action, @RequestParam(required = false) String outcome,
                                                      @RequestParam(required = false) UUID actorId, @RequestParam(required = false) Instant from, @RequestParam(required = false) Instant to,
                                                      @RequestParam(defaultValue = "false") boolean security, @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "50") int size) {
        return ApiResponse.ok(audit.platform(me, new AuditQueryService.Filter(orgId, action, outcome, actorId, from, to, security), page, size));
    }
}
