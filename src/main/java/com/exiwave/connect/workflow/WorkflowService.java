package com.exiwave.connect.workflow;

import com.exiwave.common.api.PageResponse;
import com.exiwave.common.audit.AuditService;
import com.exiwave.common.crypto.Hashing;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.connect.ConnectProperties;
import com.exiwave.connect.access.ConnectAccess;
import com.exiwave.connect.access.OrgContext;
import com.exiwave.connect.access.Permission;
import com.exiwave.connect.access.UserDirectory;
import com.exiwave.connect.domain.*;
import com.exiwave.connect.domain.ConnectEnums.*;
import com.exiwave.connect.integration.SecretCipher;
import com.exiwave.connect.support.Json;
import com.exiwave.connect.web.ConnectDtos.*;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.*;

/**
 * Workflow lifecycle: DRAFT → (PENDING_APPROVAL) → PUBLISHED ⇄ DISABLED → ARCHIVED.
 * Publishing validates the draft and snapshots it into an immutable {@link WorkflowVersion};
 * executions always run the current published version, never the editable draft.
 */
@Service
public class WorkflowService {
    public static final int MAX_DEFINITION_CHARS = 200_000;

    private final ConnectRepositories.Workflows workflows;
    private final ConnectRepositories.Versions versions;
    private final ConnectRepositories.Executions executions;
    private final ConnectRepositories.Connectors connectors;
    private final ConnectRepositories.Services services;
    private final ConnectRepositories.Organizations orgs;
    private final ConnectRepositories.BusinessAccounts businessAccounts;
    private final ConnectAccess access;
    private final UserDirectory directory;
    private final SecretCipher cipher;
    private final ConnectProperties props;
    private final AuditService audit;
    private final Clock clock;
    private final com.exiwave.connect.trust.TrustGate trust;

    public WorkflowService(ConnectRepositories.Workflows workflows, ConnectRepositories.Versions versions, ConnectRepositories.Executions executions,
                           ConnectRepositories.Connectors connectors, ConnectRepositories.Services services, ConnectRepositories.Organizations orgs,
                           ConnectRepositories.BusinessAccounts businessAccounts,
                           ConnectAccess access, UserDirectory directory, SecretCipher cipher, ConnectProperties props, AuditService audit, Clock clock,
                           com.exiwave.connect.trust.TrustGate trust) {
        this.trust = trust;
        this.businessAccounts = businessAccounts;
        this.workflows = workflows;
        this.versions = versions;
        this.executions = executions;
        this.connectors = connectors;
        this.services = services;
        this.orgs = orgs;
        this.access = access;
        this.directory = directory;
        this.cipher = cipher;
        this.props = props;
        this.audit = audit;
        this.clock = clock;
    }

    // ---------------------------------------------------------------- queries
    @Transactional(readOnly = true)
    public PageResponse<WorkflowSummary> list(AuthenticatedUser me, UUID orgId, String q, WorkflowStatus status, int page, int size) {
        OrgContext ctx = access.require(me, orgId, Permission.WORKFLOW_VIEW);
        return summaries(workflows.findAll(spec(ctx.orgId(), q, status), pageable(page, size)));
    }

    /** Admin Console: workflows across organizations. */
    @Transactional(readOnly = true)
    public PageResponse<WorkflowSummary> adminList(AuthenticatedUser me, UUID orgId, String q, WorkflowStatus status, int page, int size) {
        access.requirePlatform(me);
        return summaries(workflows.findAll(spec(orgId, q, status), pageable(page, size)));
    }

    @Transactional(readOnly = true)
    public WorkflowDetail get(AuthenticatedUser me, UUID orgId, UUID id) {
        OrgContext ctx = access.require(me, orgId, Permission.WORKFLOW_VIEW);
        return detail(load(ctx, id));
    }

    @Transactional(readOnly = true)
    public WorkflowValidator.Result validate(AuthenticatedUser me, UUID orgId, UUID id) {
        OrgContext ctx = access.require(me, orgId, Permission.WORKFLOW_VIEW);
        Workflow w = load(ctx, id);
        return validate(w.getOrgId(), definition(w.getDraftDefinition()));
    }

    @Transactional(readOnly = true)
    public List<VersionView> versions(AuthenticatedUser me, UUID orgId, UUID id) {
        OrgContext ctx = access.require(me, orgId, Permission.WORKFLOW_VIEW);
        Workflow w = load(ctx, id);
        List<WorkflowVersion> list = versions.findByWorkflowIdAndOrgIdOrderByVersionNoDesc(w.getId(), ctx.orgId());
        Map<UUID, UserRef> refs = directory.refs(list.stream().map(WorkflowVersion::getPublishedBy).toList());
        return list.stream().map(v -> version(v, refs.get(v.getPublishedBy()), v.getId().equals(w.getCurrentVersionId()))).toList();
    }

    @Transactional(readOnly = true)
    public VersionDetail version(AuthenticatedUser me, UUID orgId, UUID id, UUID versionId) {
        OrgContext ctx = access.require(me, orgId, Permission.WORKFLOW_VIEW);
        Workflow w = load(ctx, id);
        WorkflowVersion v = versions.findByIdAndOrgId(versionId, ctx.orgId()).filter(x -> x.getWorkflowId().equals(w.getId()))
                .orElseThrow(() -> ApiException.notFound("Version"));
        return new VersionDetail(version(v, directory.ref(v.getPublishedBy()), v.getId().equals(w.getCurrentVersionId())), definition(v.getDefinition()));
    }

    // ---------------------------------------------------------------- commands
    @Transactional
    public WorkflowDetail create(AuthenticatedUser me, UUID orgId, CreateWorkflow req) {
        OrgContext ctx = access.require(me, orgId, Permission.WORKFLOW_EDIT);
        if (workflows.count((r, q, cb) -> cb.and(cb.equal(r.get("orgId"), ctx.orgId()), cb.notEqual(r.get("status"), WorkflowStatus.ARCHIVED))) >= 500)
            throw ApiException.badRequest("Workflow limit reached (500).");
        WorkflowDefinition def = req.definition() == null || req.definition().nodes().isEmpty() ? starter() : req.definition();
        Instant now = clock.instant();
        Workflow w = Workflow.create().setOrgId(ctx.orgId()).setName(req.name().trim()).setDescription(req.description() == null ? "" : req.description().trim())
                .setStatus(WorkflowStatus.DRAFT).setDraftDefinition(Json.write(def, MAX_DEFINITION_CHARS, "Workflow")).setDraftDirty(true)
                .setTriggerType(triggerType(def)).setOwnerId(me.userId()).setCreatedAt(now).setUpdatedAt(now);
        workflows.saveAndFlush(w);
        audit.recordOrg(orgId, me.userId(), me.deviceId(), "WORKFLOW_CREATED", "workflow", w.getId().toString(), "SUCCESS", w.getName());
        return detail(w);
    }

    @Transactional
    public WorkflowDetail saveDraft(AuthenticatedUser me, UUID orgId, UUID id, SaveDraft req) {
        OrgContext ctx = access.require(me, orgId, Permission.WORKFLOW_EDIT);
        Workflow w = load(ctx, id);
        if (w.getStatus() == WorkflowStatus.ARCHIVED) throw ApiException.invalidState("Archived workflows cannot be edited.");
        if (req.expectedVersion() != null && req.expectedVersion() != w.getVersion())
            throw ApiException.conflict("This workflow was changed by someone else. Reload to see the latest version.");
        if (req.name() != null) w.setName(req.name().trim());
        if (req.description() != null) w.setDescription(req.description().trim());
        w.setDraftDefinition(Json.write(req.definition(), MAX_DEFINITION_CHARS, "Workflow")).setDraftDirty(true).setUpdatedAt(clock.instant());
        if (w.getCurrentVersionId() == null) w.setTriggerType(triggerType(req.definition()));
        if (w.getStatus() == WorkflowStatus.PENDING_APPROVAL && w.getCurrentVersionId() == null) w.setStatus(WorkflowStatus.DRAFT);
        workflows.saveAndFlush(w);
        return detail(w);
    }

    @Transactional
    public WorkflowDetail submitForApproval(AuthenticatedUser me, UUID orgId, UUID id) {
        OrgContext ctx = access.require(me, orgId, Permission.WORKFLOW_EDIT);
        Workflow w = load(ctx, id);
        requireValid(w);
        if (w.getStatus() == WorkflowStatus.ARCHIVED || w.getStatus() == WorkflowStatus.PENDING_APPROVAL)
            throw ApiException.invalidState("This workflow cannot be submitted now.");
        if (w.getCurrentVersionId() != null && !w.isDraftDirty()) throw ApiException.invalidState("There are no unpublished changes.");
        w.setStatus(WorkflowStatus.PENDING_APPROVAL).setUpdatedAt(clock.instant());
        workflows.saveAndFlush(w);
        audit.recordOrg(orgId, me.userId(), me.deviceId(), "WORKFLOW_SUBMITTED_FOR_APPROVAL", "workflow", id.toString(), "SUCCESS", null);
        return detail(w);
    }

    /** Validates, snapshots the draft as version N+1 and makes it current. Also approves a pending request. */
    @Transactional
    public WorkflowDetail publish(AuthenticatedUser me, UUID orgId, UUID id, PublishRequest req) {
        OrgContext ctx = access.require(me, orgId, Permission.WORKFLOW_PUBLISH);
        Workflow w = load(ctx, id);
        if (w.getStatus() == WorkflowStatus.ARCHIVED) throw ApiException.invalidState("Archived workflows cannot be published.");
        WorkflowDefinition def = requireValid(w);
        trust.requirePublishable(w, def);   // verified business (tick + subscription) + this workflow's paid month
        Instant now = clock.instant();
        int no = w.getCurrentVersionNo() + 1;
        WorkflowVersion v = versions.save(WorkflowVersion.create().setWorkflowId(w.getId()).setOrgId(ctx.orgId()).setVersionNo(no)
                .setDefinition(w.getDraftDefinition()).setNotes(req == null || req.notes() == null ? "" : req.notes().trim())
                .setPublishedBy(me.userId()).setPublishedAt(now));
        boolean approving = w.getStatus() == WorkflowStatus.PENDING_APPROVAL;
        w.setCurrentVersionId(v.getId()).setCurrentVersionNo(no).setStatus(WorkflowStatus.PUBLISHED).setDraftDirty(false).setUpdatedAt(now);
        configureTrigger(w, def, now);
        workflows.saveAndFlush(w);
        audit.recordOrg(orgId, me.userId(), me.deviceId(), approving ? "WORKFLOW_APPROVED_AND_PUBLISHED" : "WORKFLOW_PUBLISHED", "workflow", id.toString(),
                "SUCCESS", "v" + no + " " + w.getName());
        return detail(w);
    }

    @Transactional
    public WorkflowDetail setEnabled(AuthenticatedUser me, UUID orgId, UUID id, boolean enabled) {
        OrgContext ctx = access.require(me, orgId, Permission.WORKFLOW_PUBLISH);
        return toggle(me, load(ctx, id), enabled, null);
    }

    /** Admin Console: platform administrators may disable a problematic workflow in any organization. */
    @Transactional
    public WorkflowDetail adminSetEnabled(AuthenticatedUser me, UUID id, boolean enabled, String reason) {
        access.requirePlatform(me);
        Workflow w = workflows.findById(id).orElseThrow(() -> ApiException.notFound("Workflow"));
        return toggle(me, w, enabled, "platform admin" + (reason == null || reason.isBlank() ? "" : ": " + reason));
    }

    private WorkflowDetail toggle(AuthenticatedUser me, Workflow w, boolean enabled, String note) {
        Instant now = clock.instant();
        if (enabled) {
            if (w.getStatus() != WorkflowStatus.DISABLED) throw ApiException.invalidState("Only disabled workflows can be enabled.");
            if (w.getCurrentVersionId() == null) w.setStatus(WorkflowStatus.DRAFT);
            else {
                versions.findById(w.getCurrentVersionId()).ifPresent(v -> trust.requirePublishable(w, definition(v.getDefinition())));
                w.setStatus(WorkflowStatus.PUBLISHED);
                versions.findById(w.getCurrentVersionId()).ifPresent(v -> configureTrigger(w, definition(v.getDefinition()), now));
            }
        } else {
            if (w.getStatus() == WorkflowStatus.ARCHIVED || w.getStatus() == WorkflowStatus.DISABLED) throw ApiException.invalidState("The workflow is not active.");
            w.setStatus(WorkflowStatus.DISABLED).setNextRunAt(null);
        }
        w.setUpdatedAt(now);
        workflows.saveAndFlush(w);
        audit.recordOrg(w.getOrgId(), me.userId(), me.deviceId(), enabled ? "WORKFLOW_ENABLED" : "WORKFLOW_DISABLED", "workflow", w.getId().toString(), "SUCCESS", note);
        return detail(w);
    }

    @Transactional
    public void archive(AuthenticatedUser me, UUID orgId, UUID id) {
        OrgContext ctx = access.require(me, orgId, Permission.WORKFLOW_PUBLISH);
        Workflow w = load(ctx, id);
        w.setStatus(WorkflowStatus.ARCHIVED).setNextRunAt(null).setUpdatedAt(clock.instant());
        workflows.saveAndFlush(w);
        audit.recordOrg(orgId, me.userId(), me.deviceId(), "WORKFLOW_ARCHIVED", "workflow", id.toString(), "SUCCESS", null);
    }

    @Transactional
    public WorkflowDetail duplicate(AuthenticatedUser me, UUID orgId, UUID id) {
        OrgContext ctx = access.require(me, orgId, Permission.WORKFLOW_EDIT);
        Workflow src = load(ctx, id);
        String name = ("Copy of " + src.getName());
        return create(me, orgId, new CreateWorkflow(name.length() > 120 ? name.substring(0, 120) : name, src.getDescription(), definition(src.getDraftDefinition())));
    }

    /** Copies a published version back into the draft (roll back). The draft must then be published again. */
    @Transactional
    public WorkflowDetail restoreVersion(AuthenticatedUser me, UUID orgId, UUID id, UUID versionId) {
        OrgContext ctx = access.require(me, orgId, Permission.WORKFLOW_EDIT);
        Workflow w = load(ctx, id);
        WorkflowVersion v = versions.findByIdAndOrgId(versionId, ctx.orgId()).filter(x -> x.getWorkflowId().equals(w.getId()))
                .orElseThrow(() -> ApiException.notFound("Version"));
        w.setDraftDefinition(v.getDefinition()).setDraftDirty(!v.getId().equals(w.getCurrentVersionId())).setUpdatedAt(clock.instant());
        workflows.saveAndFlush(w);
        audit.recordOrg(orgId, me.userId(), me.deviceId(), "WORKFLOW_VERSION_RESTORED", "workflow", id.toString(), "SUCCESS", "v" + v.getVersionNo());
        return detail(w);
    }

    /**
     * Makes an earlier published version live again (no new version is created; the draft is untouched).
     * New chats and runs use it at once; chats already in progress stay on the version they started with.
     */
    @Transactional
    public WorkflowDetail rollback(AuthenticatedUser me, UUID orgId, UUID id, UUID versionId) {
        OrgContext ctx = access.require(me, orgId, Permission.WORKFLOW_PUBLISH);
        Workflow w = load(ctx, id);
        if (w.getStatus() == WorkflowStatus.ARCHIVED) throw ApiException.invalidState("Archived workflows cannot be rolled back.");
        WorkflowVersion v = versions.findByIdAndOrgId(versionId, ctx.orgId()).filter(x -> x.getWorkflowId().equals(w.getId()))
                .orElseThrow(() -> ApiException.notFound("Version"));
        if (v.getId().equals(w.getCurrentVersionId())) throw ApiException.invalidState("v" + v.getVersionNo() + " is already the live version.");
        WorkflowDefinition def = definition(v.getDefinition());
        WorkflowValidator.Result check = validate(ctx.orgId(), def);
        if (!check.valid()) throw new ApiException(ErrorCode.VALIDATION_FAILED, "v" + v.getVersionNo() + " is no longer valid (" + check.issues().stream().filter(i -> i.severity().equals("ERROR")).findFirst().map(WorkflowValidator.Issue::message).orElse("invalid") + "). Fix it in the draft and publish instead.");
        trust.requirePublishable(w, def);
        Instant now = clock.instant();
        int from = w.getCurrentVersionNo();
        w.setCurrentVersionId(v.getId()).setCurrentVersionNo(v.getVersionNo()).setDraftDirty(!Objects.equals(w.getDraftDefinition(), v.getDefinition())).setUpdatedAt(now);
        if (w.getStatus() != WorkflowStatus.DISABLED) w.setStatus(WorkflowStatus.PUBLISHED);
        configureTrigger(w, def, now);
        workflows.saveAndFlush(w);
        audit.recordOrg(orgId, me.userId(), me.deviceId(), "WORKFLOW_ROLLED_BACK", "workflow", id.toString(), "SUCCESS", "v" + from + " -> v" + v.getVersionNo());
        return detail(w);
    }

    /** Reveals (audited) or rotates the webhook signing secret. */
    @Transactional
    public WebhookSecret webhookSecret(AuthenticatedUser me, UUID orgId, UUID id, boolean rotate) {
        OrgContext ctx = access.require(me, orgId, Permission.WORKFLOW_PUBLISH);
        Workflow w = load(ctx, id);
        if (w.getWebhookToken() == null) throw ApiException.invalidState("Publish the workflow with a Webhook trigger first.");
        if (rotate || w.getWebhookSecretCt() == null) {
            w.setWebhookSecretCt(cipher.encrypt("whsec_" + Hashing.randomToken(24))).setUpdatedAt(clock.instant());
            workflows.saveAndFlush(w);
        }
        audit.recordOrg(orgId, me.userId(), me.deviceId(), rotate ? "WEBHOOK_SECRET_ROTATED" : "WEBHOOK_SECRET_REVEALED", "workflow", id.toString(), "SUCCESS", null);
        return new WebhookSecret(webhookUrl(w), cipher.decrypt(w.getWebhookSecretCt()), "X-ExiWave-Signature", "sha256=HMAC_SHA256(secret, rawBody) hex");
    }

    // ---------------------------------------------------------------- internals
    public Workflow load(OrgContext ctx, UUID id) {
        return workflows.findByIdAndOrgId(id, ctx.orgId()).orElseThrow(() -> ApiException.notFound("Workflow"));
    }

    public WorkflowValidator.Result validate(UUID orgId, WorkflowDefinition def) {
        return WorkflowValidator.validate(def, WorkflowValidator.lookups(
                cid -> connectors.findByIdAndOrgId(cid, orgId).map(c -> c.getType().name()),
                sid -> services.findByIdAndOrgId(sid, orgId).isPresent(),
                bid -> businessAccounts.findByIdAndOrgId(bid, orgId).isPresent(),
                () -> orgs.findById(orgId).map(Organization::getAllowedLinkDomains).orElse(List.of())),
                props.engine().maxRetryAttempts(), props.engine().maxRetryBackoff().toMillis());
    }

    private WorkflowDefinition requireValid(Workflow w) {
        WorkflowDefinition def = definition(w.getDraftDefinition());
        WorkflowValidator.Result r = validate(w.getOrgId(), def);
        if (!r.valid()) {
            Map<String, String> details = new LinkedHashMap<>();
            int i = 0;
            for (WorkflowValidator.Issue issue : r.issues()) if (issue.severity().equals("ERROR")) details.put((issue.nodeId() == null ? "workflow" : issue.nodeId()) + "#" + (i++), issue.message());
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "Fix the workflow's errors before publishing.", details);
        }
        return def;
    }

    private void configureTrigger(Workflow w, WorkflowDefinition def, Instant now) {
        WorkflowDefinition.Node t = def.trigger();
        String type = t == null ? null : t.type();
        w.setTriggerType(type).setScheduleIntervalS(null).setNextRunAt(null).setBusinessAccountId(null);
        NodeType tt = type == null ? null : NodeType.parse(type).orElse(null);
        if (tt != null && tt.isConversationTrigger()) {
            try {
                w.setBusinessAccountId(UUID.fromString(String.valueOf(t.cfg().get("businessAccountId"))));
            } catch (IllegalArgumentException ignored) {
                // the validator requires an existing business account of this organization
            }
        }
        w.setScheduleRule(null);
        if ("TRIGGER_SCHEDULE".equals(type)) {
            Optional<ScheduleRule> rule = ScheduleRule.fromConfig(t.cfg());
            if (rule.isPresent()) w.setScheduleRule(rule.get().encode()).setNextRunAt(rule.get().next(now));
            else {
                int minutes = (int) Double.parseDouble(String.valueOf(t.cfg().get("intervalMinutes")));
                w.setScheduleIntervalS(minutes * 60).setNextRunAt(now.plus(Duration.ofMinutes(minutes)));
            }
        }
        if ("TRIGGER_WEBHOOK".equals(type) && w.getWebhookToken() == null) {
            w.setWebhookToken(Hashing.randomToken(18).replaceAll("[^A-Za-z0-9]", "x"));
            w.setWebhookSecretCt(cipher.encrypt("whsec_" + Hashing.randomToken(24)));
        }
        if ("TRIGGER_FORM".equals(type)) {
            try {
                UUID sid = UUID.fromString(String.valueOf(t.cfg().get("serviceId")));
                services.findByIdAndOrgId(sid, w.getOrgId()).ifPresent(s -> { s.setWorkflowId(w.getId()).setUpdatedAt(now); services.save(s); });
            } catch (IllegalArgumentException ignored) {
                // validator already rejected bad ids
            }
        }
    }

    public static WorkflowDefinition definition(String json) {
        return json == null ? WorkflowDefinition.empty() : Json.read(json, WorkflowDefinition.class);
    }

    static String triggerType(WorkflowDefinition def) {
        WorkflowDefinition.Node t = def.trigger();
        return t == null ? null : t.type();
    }

    static WorkflowDefinition starter() {
        return new WorkflowDefinition(List.of(new WorkflowDefinition.Node("trigger", "TRIGGER_MANUAL", "Manual Trigger",
                new WorkflowDefinition.Position(80, 160), Map.of(), null, null)), List.of());
    }

    private String webhookUrl(Workflow w) {
        return w.getWebhookToken() == null ? null : props.publicBaseUrl().replaceAll("/+$", "") + "/api/v1/public/connect/hooks/" + w.getWebhookToken();
    }

    private String apiUrl(Workflow w) {
        return props.publicBaseUrl().replaceAll("/+$", "") + "/api/v1/public/connect/workflows/" + w.getId() + "/runs";
    }

    private WorkflowDetail detail(Workflow w) {
        WorkflowDefinition def = definition(w.getDraftDefinition());
        TriggerInfo trig = new TriggerInfo(w.getTriggerType(),
                "TRIGGER_WEBHOOK".equals(w.getTriggerType()) ? webhookUrl(w) : "TRIGGER_API".equals(w.getTriggerType()) ? apiUrl(w) : null,
                w.getWebhookSecretCt() != null, w.getScheduleRule() != null || w.getScheduleIntervalS() == null ? null : w.getScheduleIntervalS() / 60, w.getNextRunAt(),
                w.getScheduleRule() != null ? ScheduleRule.decode(w.getScheduleRule()).describe()
                        : w.getScheduleIntervalS() != null && "TRIGGER_SCHEDULE".equals(w.getTriggerType()) ? "Every " + w.getScheduleIntervalS() / 60 + " minutes" : null);
        List<UUID> linked = services.findByWorkflowId(w.getId()).stream().map(ServiceDefinition::getId).toList();
        return new WorkflowDetail(summaries(List.of(w)).get(0), def, validate(w.getOrgId(), def), w.getVersion(), trig, linked,
                trust.publishBlockers(w, def));
    }

    private PageResponse<WorkflowSummary> summaries(Page<Workflow> p) {
        return new PageResponse<>(summaries(p.getContent()), p.getNumber(), p.getSize(), p.getTotalElements(), p.getTotalPages(), p.hasNext());
    }

    private List<WorkflowSummary> summaries(List<Workflow> list) {
        if (list.isEmpty()) return List.of();
        Map<UUID, Stats> stats = new HashMap<>();
        for (Object[] r : executions.statsFor(list.stream().map(Workflow::getId).toList(), clock.instant().minus(Duration.ofDays(30)))) {
            long total = ((Number) r[1]).longValue(), ok = ((Number) r[2]).longValue(), failed = ((Number) r[3]).longValue();
            long finished = ok + failed;
            stats.put((UUID) r[0], new Stats(total, ok, failed, finished == 0 ? null : ok * 100.0 / finished, r[4] == null ? null : ((Number) r[4]).doubleValue(), (Instant) r[5]));
        }
        Map<UUID, UserRef> owners = directory.refs(list.stream().map(Workflow::getOwnerId).toList());
        Map<UUID, String> orgNames = new HashMap<>();
        orgs.findByIdIn(list.stream().map(Workflow::getOrgId).distinct().toList()).forEach(o -> orgNames.put(o.getId(), o.getName()));
        return list.stream().map(w -> new WorkflowSummary(w.getId(), w.getOrgId(), orgNames.get(w.getOrgId()), w.getName(), w.getDescription(), w.getStatus(), w.getTriggerType(), w.getCurrentVersionNo(),
                w.isDraftDirty(), owners.get(w.getOwnerId()), w.getUpdatedAt(), w.getCreatedAt(),
                stats.getOrDefault(w.getId(), new Stats(0, 0, 0, null, null, null)))).toList();
    }

    private static VersionView version(WorkflowVersion v, UserRef by, boolean current) {
        return new VersionView(v.getId(), v.getVersionNo(), v.getNotes(), by, v.getPublishedAt(), current);
    }

    private static Specification<Workflow> spec(UUID orgId, String q, WorkflowStatus status) {
        return (r, cq, cb) -> {
            List<jakarta.persistence.criteria.Predicate> p = new ArrayList<>();
            if (orgId != null) p.add(cb.equal(r.get("orgId"), orgId));
            if (q != null && !q.isBlank()) p.add(cb.like(cb.lower(r.get("name")), "%" + q.trim().toLowerCase().replace("%", "") + "%"));
            if (status != null) p.add(cb.equal(r.get("status"), status));
            else p.add(cb.notEqual(r.get("status"), WorkflowStatus.ARCHIVED));
            return cb.and(p.toArray(new jakarta.persistence.criteria.Predicate[0]));
        };
    }

    private static PageRequest pageable(int page, int size) {
        return PageRequest.of(Math.max(page, 0), Math.min(Math.max(size, 1), 100), Sort.by(Sort.Direction.DESC, "updatedAt"));
    }

}
