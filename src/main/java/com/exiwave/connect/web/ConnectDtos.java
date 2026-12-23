package com.exiwave.connect.web;

import com.exiwave.connect.domain.ConnectEnums.*;
import com.exiwave.connect.workflow.WorkflowDefinition;
import com.exiwave.connect.workflow.WorkflowValidator;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;

import com.exiwave.common.api.PageResponse;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/** Request/response contracts for ExiWave Connect + Admin Console (see docs/exiwave/API_CONTRACTS.md). */
public final class ConnectDtos {
    private ConnectDtos() {}

    // ---------------------------------------------------------------- identity / orgs
    public record MembershipView(UUID orgId, String orgName, String orgSlug, OrgCategory category, OrgStatus orgStatus, OrgRole role, List<String> permissions) {}
    public record ConnectMe(UUID userId, String displayName, PlatformRole platformRole, List<MembershipView> memberships, int pendingInvitations) {}

    public record CreateOrg(@NotBlank @Size(max = 120) String name, @NotNull OrgCategory category, @Size(max = 500) String description,
                            @Size(max = 24) String adminPhoneNumber) {}
    public record UpdateOrg(@Size(min = 1, max = 120) String name, OrgCategory category, @Size(max = 500) String description, Map<String, Object> settings,
                            @Valid OrgProfileUpdate profile) {}
    /** Every field is optional; null = unchanged, "" = cleared. */
    public record OrgProfileUpdate(Industry industry, @Size(max = 500) String logoUrl, @Size(max = 300) String website,
                                   @Size(max = 255) @Email String contactEmail, @Size(max = 24) String contactPhone,
                                   @Size(max = 20) List<@Size(max = 253) String> allowedLinkDomains,
                                   /** Catalogue sector / sub-industry codes ("" clears the sub-industry). */ @Size(max = 48) String industryCode,
                                   @Size(max = 48) String subIndustryCode) {
        public OrgProfileUpdate(Industry industry, String logoUrl, String website, String contactEmail, String contactPhone, List<String> allowedLinkDomains) {
            this(industry, logoUrl, website, contactEmail, contactPhone, allowedLinkDomains, null, null);
        }
    }
    /** {@code industry}: verification family; {@code industryCode}/{@code subIndustryCode}: the catalogue choice with display names. */
    public record OrgProfile(Industry industry, String logoUrl, String website, String contactEmail, String contactPhone, List<String> allowedLinkDomains,
                             String industryCode, String industryName, String subIndustryCode, String subIndustryName, boolean selfRegistered) {}
    /** "Register your business": the signed-in person creates an organization and becomes its owner. */
    public record RegisterBusiness(@NotBlank @Size(min = 2, max = 120) String name, @NotBlank @Size(max = 48) String industryCode,
                                   @Size(max = 48) String subIndustryCode, @Size(max = 500) String description, @Size(max = 300) String website,
                                   @AssertTrue(message = "Accept the ExiWave Connect business terms.") boolean acceptTerms) {}
    public record OrgStatusChange(@NotNull OrgStatus status, @Size(max = 300) String reason) {}

    /** 23 Dec (owner): what deleting an organization would stop — shown before the owner confirms. */
    public record OrgDeletionCheck(String orgName, List<ActiveSubscription> activeSubscriptions, int liveWorkflows, int businessAccounts, int members) {}
    /** kind: VERIFICATION (the tick, per business account) or WORKFLOW (a workflow's paid month). */
    public record ActiveSubscription(String kind, String name, java.time.Instant paidUntil) {}
    /** Type the organization's name; with active subscriptions also acknowledge they stop without a refund. */
    public record DeleteOrg(@NotBlank @Size(max = 120) String confirmName, boolean acknowledgeSubscriptions) {}
    public record OrgView(UUID id, String name, String slug, OrgCategory category, OrgStatus status, String description, Map<String, Object> settings,
                          long members, long workflows, long activeWorkflows, long connectors, long services, Instant createdAt, Instant updatedAt, long version,
                          OrgProfile profile, long businessAccounts, long catalogItems) {}

    // ---------------------------------------------------------------- business accounts (M1)
    public record CreateBusinessAccount(@NotBlank @Size(max = 30) String handle, @NotBlank @Size(max = 80) String displayName, @Size(max = 200) String about,
                                        Industry category) {
        public CreateBusinessAccount(String handle, String displayName, String about) { this(handle, displayName, about, null); }
    }
    public record UpdateBusinessAccount(@Size(min = 1, max = 80) String displayName, @Size(max = 200) String about, BusinessStatus status, Long expectedVersion,
                                        Industry category) {
        public UpdateBusinessAccount(String displayName, String about, BusinessStatus status, Long expectedVersion) { this(displayName, about, status, expectedVersion, null); }
    }
    /** {@code tickStatus}: the reviewed category tick; {@code planActive}: a paid plan is running (both needed to publish and answer chats). */
    public record BusinessAccountView(UUID id, UUID orgId, UUID userId, String handle, String displayName, String about, BusinessStatus status,
                                      boolean verified, Instant verifiedAt, int keyVersion, Instant keyCreatedAt, Instant createdAt, Instant updatedAt, long version,
                                      Industry category, String tickStatus, Instant tickExpiresAt, boolean planActive, String planInterval, Instant planExpiresAt) {}
    public record VerifyBusinessAccount(boolean verified) {}
    /** What an app user sees when searching for a business. */
    /** {@code available}: the business answers chats right now (active account of an active organization). */
    /** {@code category} / {@code categoryLabel}: the category the tick was granted for (null when not verified). */
    public record BusinessDirectoryEntry(UUID id, UUID userId, String handle, String displayName, String about, boolean verified,
                                         String orgName, Industry industry, String logoUrl, String website, boolean available,
                                         Industry category, String categoryLabel) {}

    /** A business's shop for customers in the app: what it sells, by category, with photos and prices. */
    public record ShopView(BusinessDirectoryEntry business, List<ShopCategory> categories, PageResponse<Map<String, Object>> items) {}
    public record ShopCategory(String name, long count) {}

    // ---------------------------------------------------------------- catalog (M1)
    public record SaveCatalogItem(@NotNull CatalogItemType type, @NotBlank @Size(max = 120) String name, @Size(max = 1000) String description,
                                  @Size(max = 60) String category, @Size(max = 500) String imageUrl, @Min(-100000) @Max(100000) Integer displayOrder,
                                  Availability availability, @PositiveOrZero @Max(100_000_000_000L) Long priceMinor, @Pattern(regexp = "^[A-Z]{3}$") String currency,
                                  @Size(max = 120) String externalId, @Pattern(regexp = "NONE|OPEN_URL|START_WORKFLOW|SHOW_DETAILS") String actionType,
                                  @Size(max = 500) String url, UUID workflowId, UUID serviceId,
                                  @Size(max = 12) Map<@Pattern(regexp = "^[a-z]{2}(-[A-Z]{2})?$") String, Map<@Pattern(regexp = "name|description|category") String, @Size(max = 1000) String>> localized,
                                  CatalogStatus status, Long expectedVersion) {}
    public record CatalogItemView(UUID id, UUID orgId, CatalogItemType type, String name, String description, String category, String imageUrl,
                                  int displayOrder, Availability availability, Long priceMinor, String currency, String externalId, String actionType,
                                  String url, UUID workflowId, UUID serviceId, Map<String, Object> localized, CatalogStatus status,
                                  Instant createdAt, Instant updatedAt, long version, UUID sourceId) {}

    public record UserRef(UUID userId, String displayName, String phoneHint) {}
    public record MemberView(UUID userId, String displayName, String phoneHint, OrgRole role, MemberStatus status, Instant joinedAt, UUID addedBy) {}
    public record InviteMember(@NotBlank @Size(max = 24) String phoneNumber, @NotNull OrgRole role) {}
    public record ChangeRole(@NotNull OrgRole role) {}
    public record InvitationView(UUID id, UUID orgId, String orgName, String phoneHint, OrgRole role, InvitationStatus status, Instant createdAt, Instant expiresAt) {}
    /** Either an immediate membership (the user already had one and was re-activated) or a pending invitation. */
    public record InviteResult(InvitationView invitation, MemberView member) {}

    // ---------------------------------------------------------------- workflows
    public record CreateWorkflow(@NotBlank @Size(max = 120) String name, @Size(max = 500) String description, WorkflowDefinition definition) {}
    public record SaveDraft(@Size(min = 1, max = 120) String name, @Size(max = 500) String description, @NotNull WorkflowDefinition definition, Long expectedVersion) {}
    public record PublishRequest(@Size(max = 300) String notes) {}
    public record WorkflowSummary(UUID id, UUID orgId, String orgName, String name, String description, WorkflowStatus status, String triggerType, int currentVersionNo, boolean draftDirty,
                                  UserRef owner, Instant updatedAt, Instant createdAt, Stats stats) {}
    public record Stats(long executions, long succeeded, long failed, Double successRate, Double avgDurationMs, Instant lastRunAt) {}
    public record WorkflowDetail(WorkflowSummary workflow, WorkflowDefinition draft, WorkflowValidator.Result validation, long version,
                                 TriggerInfo trigger, List<UUID> linkedServices,
                                 /** What stops publishing right now (category tick, plan); empty = can publish. */ List<String> publishBlockers) {}
    /** {@code schedule}: when a schedule runs, in plain words ("Every day at 9:00 am (India time)"); null for other triggers. */
    public record TriggerInfo(String type, String endpoint, boolean hasSecret, Integer intervalMinutes, Instant nextRunAt, String schedule) {}
    public record VersionView(UUID id, int versionNo, String notes, UserRef publishedBy, Instant publishedAt, boolean current) {}
    public record VersionDetail(VersionView version, WorkflowDefinition definition) {}
    public record RunRequest(Map<String, Object> input, @Size(max = 100) String idempotencyKey) {}
    public record WebhookSecret(String endpoint, String secret, String signatureHeader, String algorithm) {}

    // ---------------------------------------------------------------- executions
    public record ExecutionView(UUID id, UUID workflowId, String workflowName, int versionNo, String triggerType, ExecutionStatus status, boolean testRun,
                                String errorCode, String errorMessage, Instant createdAt, Instant startedAt, Instant finishedAt, Long durationMs, int nodeCount,
                                UUID retryOf, UserRef triggeredBy, Instant waitingUntil) {
        public ExecutionView(UUID id, UUID workflowId, String workflowName, int versionNo, String triggerType, ExecutionStatus status, boolean testRun,
                             String errorCode, String errorMessage, Instant createdAt, Instant startedAt, Instant finishedAt, Long durationMs, int nodeCount,
                             UUID retryOf, UserRef triggeredBy) {
            this(id, workflowId, workflowName, versionNo, triggerType, status, testRun, errorCode, errorMessage, createdAt, startedAt, finishedAt, durationMs, nodeCount, retryOf, triggeredBy, null);
        }
    }
    public record NodeRunView(String nodeId, String nodeType, String label, NodeRunStatus status, int attempts, String port, Object output, String error,
                              Instant startedAt, Instant finishedAt, long durationMs) {}
    public record ExecutionDetail(ExecutionView execution, Object input, Object output, List<NodeRunView> nodes, WorkflowDefinition definition,
                                  UUID serviceRequestId) {}

    // ---------------------------------------------------------------- connectors
    public record SaveConnector(@NotBlank @Size(max = 120) String name, @NotNull ConnectorType type, ConnectorMode mode, @Size(max = 500) String baseUrl,
                                ConnectorAuth authType, @Size(max = 64) @Pattern(regexp = "[A-Za-z0-9-]*") String authHeader,
                                @Size(max = 1000) String secret, Map<String, Object> config, Long expectedVersion) {}
    public record ConnectorView(UUID id, String name, ConnectorType type, ConnectorMode mode, String baseUrl, ConnectorAuth authType, String authHeader,
                                boolean hasSecret, Map<String, Object> config, ConnectorStatus status, Instant lastCheckedAt, Instant lastSuccessAt,
                                String lastError, long calls24h, Instant createdAt, Instant updatedAt, long version, String orgName, UUID orgId) {}
    public record ConnectorCallView(UUID id, UUID executionId, String nodeId, String purpose, String method, String path, Integer statusCode,
                                    String outcome, String error, long durationMs, Integer responseBytes, Instant createdAt) {}
    public record TestResult(boolean ok, String outcome, Integer statusCode, long durationMs, String message) {}

    // ---------------------------------------------------------------- services
    public record FormField(@NotBlank @Pattern(regexp = "[A-Za-z][A-Za-z0-9_]{0,40}") String name, @NotBlank @Size(max = 80) String label,
                            @Pattern(regexp = "TEXT|NUMBER|DATE|EMAIL|PHONE|SELECT|TEXTAREA") String type, boolean required,
                            List<@Size(max = 80) String> options) {}
    public record SaveService(@NotBlank @Size(max = 120) String name, @NotNull ServiceCategory category, @Size(max = 500) String description,
                              @Valid @Size(max = 40) List<FormField> fields, UUID workflowId, UUID connectorId, Long expectedVersion) {}
    /** {@code operational}: CONFIGURED (live workflow + verified/sandbox-free deps), SIMULATED (sandbox), UNAVAILABLE (missing/failed dependency). */
    public record ServiceView(UUID id, UUID orgId, String orgName, String name, ServiceCategory category, String description, ServiceStatus status,
                              List<FormField> fields, UUID workflowId, String workflowName, String workflowStatus, UUID connectorId, String connectorName,
                              String connectorStatus, String integration, List<String> integrationIssues, long requests30d, Instant updatedAt, long version) {}
    public record SubmitRequest(@NotNull Map<String, Object> data) {}
    public record RequestView(UUID id, String reference, UUID serviceId, String serviceName, String orgName, RequestStatus status, String statusNote,
                              Map<String, Object> data, UUID executionId, String executionStatus, UserRef applicant, Instant createdAt, Instant updatedAt) {}

    // ---------------------------------------------------------------- tasks / notifications / api keys
    public record TaskView(UUID id, TaskKind kind, String title, String details, String priority, TaskStatus status, String resolution, UUID executionId,
                           UUID requestId, UserRef resolvedBy, Instant createdAt, Instant updatedAt) {}
    public record ResolveTask(@NotBlank @Size(max = 500) String resolution, RequestStatus requestStatus) {}
    public record NotificationView(UUID id, NotificationChannel channel, String recipient, String subject, String body, NotificationStatus status,
                                   String detail, UUID executionId, Instant readAt, Instant createdAt, String orgName) {}
    public record CreateApiKey(@NotBlank @Size(max = 120) String name, @Min(1) @Max(6000) Integer rateLimitPerMin, @Min(1) @Max(730) Integer expiresInDays) {}
    public record ApiKeyView(UUID id, UUID orgId, String orgName, String name, String keyPrefix, CredentialStatus status, int rateLimitPerMin, Instant lastUsedAt,
                             long useCount, UserRef createdBy, Instant createdAt, Instant revokedAt, Instant expiresAt) {}
    public record ApiKeyCreated(ApiKeyView key, String apiKey) {}

    // ---------------------------------------------------------------- audit / analytics
    public record AuditView(UUID id, Instant occurredAt, UserRef actor, String action, String targetType, String targetId, String outcome,
                            String metadata, UUID orgId, String orgName, String requestId) {}
    public record Point(String date, long value) {}
    public record Series(String name, List<Point> points) {}
    public record ConnectDashboard(long executions, long succeeded, long failed, Double successRate, Double avgDurationMs, long activeWorkflows,
                                   long running, long queued, List<ExecutionView> recent, List<Series> trends, Map<String, Long> byStatus,
                                   long openTasks, long connectorsConnected, long connectorsFailing, Instant from, Instant to) {}
    public record HealthItem(String name, String status, String detail, Double metric, String metricLabel) {}
    public record Kpi(String key, String label, Long value, Double numeric, String unit, Double changePct, String note, boolean available) {}
    public record Pending(long workflowApprovals, long userInvitations, long systemAlerts, long connectorUpdates) {}
    public record TopService(UUID serviceId, String name, String orgName, long requests, Double successRate) {}
    public record Slice(String label, long value) {}
    public record AdminOverview(List<Kpi> kpis, List<Series> usage, List<HealthItem> health, List<AuditView> recentActivity, Pending pending,
                                List<TopService> topServices, List<Slice> organizations, List<ConnectorView> integrations, List<String> alerts,
                                Instant from, Instant to) {}
    /**
     * 23 Dec (owner, for safety): {@code phoneNumber} is the full number and is filled only for super administrators
     * (null for platform admins, who keep {@code phoneHint}). Location = what the person typed in their profile, and the
     * approximate place of their last sign-in (from its IP address) — ExiWave does not track location otherwise.
     */
    public record AdminUserView(UUID userId, String displayName, String phoneHint, String state, PlatformRole platformRole,
                                List<MembershipView> memberships, Instant createdAt, String phoneNumber, String username, String accountType,
                                String profileLocation, String signInLocation, Instant lastSignInAt, Instant lastActiveAt, Instant removalAt) {
        public AdminUserView(UUID userId, String displayName, String phoneHint, String state, PlatformRole platformRole, List<MembershipView> memberships, Instant createdAt) {
            this(userId, displayName, phoneHint, state, platformRole, memberships, createdAt, null, null, null, null, null, null, null, null);
        }
    }
    public record RemoveUser(@NotBlank @Size(max = 300) String reason) {}
    public record DeleteUser(@NotBlank @Size(max = 300) String reason, @NotBlank String confirm) {}
    public record GrantPlatformRole(PlatformRole role) {}
    public record SuspendUser(boolean suspended, @Size(max = 300) String reason) {}
}
