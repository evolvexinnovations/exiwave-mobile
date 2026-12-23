package com.exiwave.connect.engine;

import com.exiwave.common.api.PageResponse;
import com.exiwave.common.audit.AuditService;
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
import com.exiwave.connect.support.Json;
import com.exiwave.connect.web.ConnectDtos.*;
import com.exiwave.connect.workflow.NodeType;
import com.exiwave.connect.workflow.WorkflowDefinition;
import com.exiwave.connect.workflow.WorkflowService;
import com.exiwave.connect.workflow.WorkflowValidator;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Instant;
import java.util.*;

/**
 * Starting executions (manual, test, API, webhook, schedule, form) and reading/operating on them.
 * Only published versions run, except explicit test runs (dry-run of the draft, side effects simulated).
 */
@Service
public class ExecutionService {
    private static final int MAX_INPUT_CHARS = 64_000;
    private static final List<ExecutionStatus> ACTIVE = List.of(ExecutionStatus.QUEUED, ExecutionStatus.RUNNING);

    private final ConnectRepositories.Executions executions;
    private final ConnectRepositories.NodeExecutions nodeRuns;
    private final ConnectRepositories.Workflows workflows;
    private final ConnectRepositories.Versions versions;
    private final ConnectRepositories.Organizations orgs;
    private final ConnectRepositories.Requests requests;
    private final ConnectAccess access;
    private final WorkflowService workflowService;
    private final UserDirectory directory;
    private final ConnectProperties props;
    private final AuditService audit;
    private final Clock clock;
    private final ConnectRepositories.Conversations conversations;
    private final com.exiwave.connect.trust.TrustGate trustGate;

    private final org.springframework.context.ApplicationEventPublisher events;
    private final com.exiwave.connect.approval.ApprovalService approvals;

    /** Wakes the engine right after the transaction commits (see {@link ExecutionEngine#onQueued}). */
    private void queued(WorkflowExecution e) { events.publishEvent(new ExecutionEngine.ExecutionQueued(e.getId())); }

    public ExecutionService(ConnectRepositories.Executions executions, ConnectRepositories.NodeExecutions nodeRuns, ConnectRepositories.Workflows workflows,
                            ConnectRepositories.Versions versions, ConnectRepositories.Organizations orgs, ConnectRepositories.Requests requests,
                            ConnectAccess access, WorkflowService workflowService, UserDirectory directory, ConnectProperties props, AuditService audit, Clock clock,
                            ConnectRepositories.Conversations conversations, com.exiwave.connect.trust.TrustGate trustGate,
                            org.springframework.context.ApplicationEventPublisher events,
                            @org.springframework.context.annotation.Lazy com.exiwave.connect.approval.ApprovalService approvals) {
        this.events = events;
        this.approvals = approvals;
        this.trustGate = trustGate;
        this.executions = executions;
        this.nodeRuns = nodeRuns;
        this.workflows = workflows;
        this.versions = versions;
        this.orgs = orgs;
        this.requests = requests;
        this.access = access;
        this.workflowService = workflowService;
        this.directory = directory;
        this.props = props;
        this.audit = audit;
        this.clock = clock;
        this.conversations = conversations;
    }

    // ---------------------------------------------------------------- starting
    /** "Run now" from the console: runs the current published version. */
    @Transactional
    public ExecutionView run(AuthenticatedUser me, UUID orgId, UUID workflowId, RunRequest req) {
        OrgContext ctx = access.require(me, orgId, Permission.WORKFLOW_RUN);
        Workflow w = workflowService.load(ctx, workflowId);
        requireBatch(WorkflowService.definition(w.getDraftDefinition()));
        WorkflowExecution e = startInternal(w, "TRIGGER_MANUAL", req == null || req.input() == null ? Map.of() : req.input(),
                req == null ? null : req.idempotencyKey(), me.userId());
        audit.recordOrg(orgId, me.userId(), me.deviceId(), "WORKFLOW_RUN", "execution", e.getId().toString(), "SUCCESS", null);
        return view(e, w.getName(), directory.ref(me.userId()));
    }

    /** Test run of the current draft. Side-effecting steps are simulated; conditions/validation run for real. */
    @Transactional
    public ExecutionView test(AuthenticatedUser me, UUID orgId, UUID workflowId, RunRequest req) {
        OrgContext ctx = access.require(me, orgId, Permission.WORKFLOW_EDIT);
        Workflow w = workflowService.load(ctx, workflowId);
        WorkflowDefinition def = WorkflowService.definition(w.getDraftDefinition());
        requireBatch(def);
        WorkflowValidator.Result v = workflowService.validate(ctx.orgId(), def);
        if (!v.valid()) throw new ApiException(ErrorCode.VALIDATION_FAILED, "Fix the workflow's errors before testing it.");
        Map<String, Object> input = req != null && req.input() != null ? req.input() : sampleInput(def);
        backpressure(ctx.orgId());
        Instant now = clock.instant();
        WorkflowExecution e = WorkflowExecution.create().setOrgId(ctx.orgId()).setWorkflowId(w.getId()).setVersionNo(w.getCurrentVersionNo())
                .setTriggerType(def.trigger().type()).setStatus(ExecutionStatus.QUEUED).setTestRun(true)
                .setInput(Json.write(input, MAX_INPUT_CHARS, "Input")).setDefinition(w.getDraftDefinition()).setTriggeredBy(me.userId()).setCreatedAt(now);
        executions.save(e);
        queued(e);
        return view(e, w.getName(), directory.ref(me.userId()));
    }

    /** Chat workflows run turn by turn in a business conversation; Run/Test would start them without a chat. */
    private static void requireBatch(WorkflowDefinition def) {
        var t = def.trigger() == null ? null : com.exiwave.connect.workflow.NodeType.parse(def.trigger().type()).orElse(null);
        if (t != null && t.isConversationTrigger())
            throw ApiException.badRequest("This is a chat workflow: try it with Simulate chat, or message the business account in ExiWave.");
    }

    /**
     * Core start used by every trigger. The workflow must be runnable (a published version, not disabled or archived)
     * and the organization ACTIVE. Duplicate idempotency keys return the existing execution.
     */
    @Transactional(noRollbackFor = ApiException.class)
    public WorkflowExecution startInternal(Workflow w, String trigger, Map<String, Object> input, String idempotencyKey, UUID triggeredBy) {
        if (w.getCurrentVersionId() == null || !(w.getStatus() == WorkflowStatus.PUBLISHED || w.getStatus() == WorkflowStatus.PENDING_APPROVAL))
            throw ApiException.invalidState("Only published, enabled workflows can run.");
        Organization org = orgs.findById(w.getOrgId()).orElseThrow(() -> ApiException.notFound("Organization"));
        if (org.getStatus() != OrgStatus.ACTIVE) throw ApiException.invalidState("The organization is not active.");
        trustGate.requireRunnable(w);   // the organization's business tick + plan are still active
        String key = idempotencyKey == null || idempotencyKey.isBlank() ? null : idempotencyKey.trim();
        if (key != null) {
            // Simultaneous deliveries of one request wait here for each other, so the later ones find the first execution
            // instead of hitting the unique index (which aborts the transaction and used to answer HTTP 500).
            executions.lockIdempotencyKey("connect-run:" + w.getId() + ":" + key);
            Optional<WorkflowExecution> dup = executions.findByWorkflowIdAndIdempotencyKey(w.getId(), key);
            if (dup.isPresent()) return dup.get();
        }
        backpressure(w.getOrgId());
        WorkflowVersion v = versions.findById(w.getCurrentVersionId()).orElseThrow(() -> ApiException.notFound("Version"));
        WorkflowExecution e = WorkflowExecution.create().setOrgId(w.getOrgId()).setWorkflowId(w.getId()).setVersionId(v.getId()).setVersionNo(v.getVersionNo())
                .setTriggerType(trigger).setStatus(ExecutionStatus.QUEUED).setTestRun(false).setIdempotencyKey(key)
                .setInput(Json.write(input == null ? Map.of() : input, MAX_INPUT_CHARS, "Input")).setTriggeredBy(triggeredBy).setCreatedAt(clock.instant());
        try {
            WorkflowExecution saved = executions.saveAndFlush(e);
            queued(saved);
            return saved;
        } catch (DataIntegrityViolationException race) {
            return executions.findByWorkflowIdAndIdempotencyKey(w.getId(), key).orElseThrow(() -> race);
        }
    }

    private void backpressure(UUID orgId) {
        if (executions.countActiveNow(orgId, java.time.Instant.now()) >= props.engine().maxQueued())
            throw new ApiException(ErrorCode.QUOTA_EXCEEDED, "Too many executions are waiting. Try again shortly.");
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> sampleInput(WorkflowDefinition def) {
        Object s = def.trigger() == null ? null : def.trigger().cfg().get("sampleInput");
        if (s instanceof Map<?, ?> m) return (Map<String, Object>) m;
        if (s instanceof String str && !str.isBlank() && Json.any(str) instanceof Map<?, ?> m) return (Map<String, Object>) m;
        return Map.of();
    }

    // ---------------------------------------------------------------- operating
    @Transactional
    public ExecutionView retry(AuthenticatedUser me, UUID orgId, UUID executionId) {
        OrgContext ctx = access.require(me, orgId, Permission.EXECUTION_MANAGE);
        WorkflowExecution old = executions.findByIdAndOrgId(executionId, ctx.orgId()).orElseThrow(() -> ApiException.notFound("Execution"));
        if (!(old.getStatus() == ExecutionStatus.FAILED || old.getStatus() == ExecutionStatus.TIMED_OUT || old.getStatus() == ExecutionStatus.CANCELLED))
            throw ApiException.invalidState("Only failed, timed-out or cancelled executions can be retried.");
        if (old.isTestRun()) throw ApiException.invalidState("Run the test again from the editor instead.");
        if (NodeType.parse(old.getTriggerType()).map(NodeType::isConversationTrigger).orElse(false))
            throw ApiException.invalidState("A business chat can't be replayed; the customer starts a new one by messaging the business.");
        Workflow w = workflows.findByIdAndOrgId(old.getWorkflowId(), ctx.orgId()).orElseThrow(() -> ApiException.notFound("Workflow"));
        if (w.getStatus() == WorkflowStatus.DISABLED || w.getStatus() == WorkflowStatus.ARCHIVED) throw ApiException.invalidState("The workflow is disabled.");
        backpressure(ctx.orgId());
        WorkflowExecution e = WorkflowExecution.create().setOrgId(ctx.orgId()).setWorkflowId(w.getId()).setVersionId(old.getVersionId()).setVersionNo(old.getVersionNo())
                .setTriggerType(old.getTriggerType()).setStatus(ExecutionStatus.QUEUED).setTestRun(false).setInput(old.getInput())
                .setTriggeredBy(me.userId()).setRetryOf(old.getId()).setCreatedAt(clock.instant());
        executions.save(e);
        queued(e);
        requests.findByExecutionId(old.getId()).ifPresent(r -> {
            r.setExecutionId(e.getId()).setStatus(RequestStatus.SUBMITTED).setStatusNote("Reprocessing").setUpdatedAt(clock.instant());
            requests.save(r);
        });
        audit.recordOrg(orgId, me.userId(), me.deviceId(), "EXECUTION_RETRIED", "execution", old.getId().toString(), "SUCCESS", "new " + e.getId());
        return view(e, w.getName(), directory.ref(me.userId()));
    }

    /**
     * Continue a failed or timed-out execution from the step that stopped it, keeping everything before it (unlike
     * Retry, which starts the whole workflow again and would repeat earlier emails or updates). Needs a checkpoint,
     * so executions from before checkpoints existed can only be retried.
     */
    @Transactional
    public ExecutionView resume(AuthenticatedUser me, UUID orgId, UUID executionId) {
        OrgContext ctx = access.require(me, orgId, Permission.EXECUTION_MANAGE);
        WorkflowExecution e = executions.findByIdAndOrgId(executionId, ctx.orgId()).orElseThrow(() -> ApiException.notFound("Execution"));
        if (!(e.getStatus() == ExecutionStatus.FAILED || e.getStatus() == ExecutionStatus.TIMED_OUT))
            throw ApiException.invalidState("Only failed or timed-out executions can be resumed.");
        if (e.isTestRun()) throw ApiException.invalidState("Run the test again from the editor instead.");
        if (NodeType.parse(e.getTriggerType()).map(NodeType::isConversationTrigger).orElse(false))
            throw ApiException.invalidState("A business chat can't be resumed; the customer starts a new one by messaging the business.");
        if (e.getCheckpoint() == null || e.getCheckpoint().contains("\"tooLarge\":true"))
            throw ApiException.invalidState("This execution has no saved progress to continue from. Use Retry to run it again from the start.");
        if (executions.findAll(spec(ctx.orgId(), new Filter(e.getWorkflowId(), null, null, null, null, true, null))).stream().anyMatch(x -> e.getId().equals(x.getRetryOf())))
            throw ApiException.invalidState("This execution was already retried.");
        Workflow w = workflows.findByIdAndOrgId(e.getWorkflowId(), ctx.orgId()).orElseThrow(() -> ApiException.notFound("Workflow"));
        if (w.getStatus() == WorkflowStatus.DISABLED || w.getStatus() == WorkflowStatus.ARCHIVED) throw ApiException.invalidState("The workflow is disabled.");
        backpressure(ctx.orgId());
        // the person checked the uncertain step: run it again
        Map<String, Object> cp = new LinkedHashMap<>(Json.map(e.getCheckpoint()));
        cp.put("inFlight", null);
        String before = e.getErrorCode();
        e.setCheckpoint(Json.write(cp)).setStatus(ExecutionStatus.QUEUED).setErrorCode(null).setErrorMessage(null).setFinishedAt(null)
                .setDurationMs(null).setClaimedBy(null).setStartedAt(null).setOutput(null);
        executions.save(e);
        queued(e);
        audit.recordOrg(orgId, me.userId(), me.deviceId(), "EXECUTION_RESUMED", "execution", e.getId().toString(), "SUCCESS", "after " + before);
        Workflow wf = w;
        return view(e, wf.getName(), directory.ref(me.userId()));
    }

    @Transactional
    public ExecutionView cancel(AuthenticatedUser me, UUID orgId, UUID executionId) {
        OrgContext ctx = access.require(me, orgId, Permission.EXECUTION_MANAGE);
        WorkflowExecution e = executions.findByIdAndOrgId(executionId, ctx.orgId()).orElseThrow(() -> ApiException.notFound("Execution"));
        if (e.getStatus().terminal()) throw ApiException.invalidState("The execution has already finished.");
        Instant now = clock.instant();
        if (e.getStatus() == ExecutionStatus.QUEUED) e.setStatus(ExecutionStatus.CANCELLED).setFinishedAt(now).setErrorCode("CANCELLED").setErrorMessage("Cancelled before it started.");
        else if (e.getStatus() == ExecutionStatus.WAITING_APPROVAL) {
            // Paused at an Approval step: stop it now and close its open approvals.
            e.setStatus(ExecutionStatus.CANCELLED).setFinishedAt(now).setErrorCode("CANCELLED").setErrorMessage("Cancelled while waiting for approval.");
            approvals.cancelFor(e.getId());
        }
        else if (e.getStatus() == ExecutionStatus.WAITING_INPUT) {
            // A business chat waiting for the customer: stop it now; the customer's next message starts afresh.
            e.setStatus(ExecutionStatus.CANCELLED).setFinishedAt(now).setErrorCode("CANCELLED").setErrorMessage("Chat stopped by a team member.");
            conversations.findByExecutionId(e.getId()).ifPresent(c -> conversations.save(c.close(ConnectEnums.ConversationStatus.CLOSED, "CANCELLED", now)));
        }
        else e.setCancelRequested(true);
        executions.save(e);
        audit.recordOrg(orgId, me.userId(), me.deviceId(), "EXECUTION_CANCELLED", "execution", executionId.toString(), "SUCCESS", null);
        return view(e, workflowName(e.getWorkflowId()), directory.ref(e.getTriggeredBy()));
    }

    // ---------------------------------------------------------------- reading
    /** {@code attention}: failed or timed-out runs nobody has retried or resumed yet (the "needs attention" / dead-letter list). */
    public record Filter(UUID workflowId, ExecutionStatus status, Instant from, Instant to, String trigger, Boolean includeTests, Boolean attention) {
        public Filter(UUID workflowId, ExecutionStatus status, Instant from, Instant to, String trigger, Boolean includeTests) {
            this(workflowId, status, from, to, trigger, includeTests, null);
        }
    }

    @Transactional(readOnly = true)
    public PageResponse<ExecutionView> list(AuthenticatedUser me, UUID orgId, Filter f, int page, int size) {
        OrgContext ctx = access.require(me, orgId, Permission.EXECUTION_VIEW);
        return page(executions.findAll(spec(ctx.orgId(), f), PageRequest.of(Math.max(page, 0), Math.min(Math.max(size, 1), 100), Sort.by(Sort.Direction.DESC, "createdAt"))));
    }

    @Transactional(readOnly = true)
    public PageResponse<ExecutionView> adminList(AuthenticatedUser me, UUID orgId, Filter f, int page, int size) {
        access.requirePlatform(me);
        return page(executions.findAll(spec(orgId, f), PageRequest.of(Math.max(page, 0), Math.min(Math.max(size, 1), 100), Sort.by(Sort.Direction.DESC, "createdAt"))));
    }

    @Transactional(readOnly = true)
    public ExecutionDetail get(AuthenticatedUser me, UUID orgId, UUID executionId) {
        OrgContext ctx = access.require(me, orgId, Permission.EXECUTION_VIEW);
        WorkflowExecution e = executions.findByIdAndOrgId(executionId, ctx.orgId()).orElseThrow(() -> ApiException.notFound("Execution"));
        String defJson = e.getVersionId() != null ? versions.findById(e.getVersionId()).map(WorkflowVersion::getDefinition).orElse(null) : e.getDefinition();
        List<NodeRunView> nodes = nodeRuns.findByExecutionIdOrderBySeq(e.getId()).stream().map(n -> new NodeRunView(n.getNodeId(), n.getNodeType(), n.getLabel(),
                n.getStatus(), n.getAttempts(), n.getPort(), Json.any(n.getOutput()), n.getError(), n.getStartedAt(), n.getFinishedAt(), n.getDurationMs())).toList();
        return new ExecutionDetail(view(e, workflowName(e.getWorkflowId()), directory.ref(e.getTriggeredBy())), Json.any(e.getInput()), Json.any(e.getOutput()), nodes,
                defJson == null ? null : WorkflowService.definition(defJson), requests.findByExecutionId(e.getId()).map(ServiceRequest::getId).orElse(null));
    }

    /** CSV export (max 5000 rows, newest first). Values are neutralised against spreadsheet formula injection. */
    @Transactional(readOnly = true)
    public String exportCsv(AuthenticatedUser me, UUID orgId, Filter f) {
        OrgContext ctx = access.require(me, orgId, Permission.EXECUTION_VIEW);
        List<WorkflowExecution> rows = executions.findAll(spec(ctx.orgId(), f), PageRequest.of(0, 5000, Sort.by(Sort.Direction.DESC, "createdAt"))).getContent();
        Map<UUID, String> names = names(rows);
        StringBuilder sb = new StringBuilder("execution_id,workflow,version,trigger,status,test_run,created_at,started_at,finished_at,duration_ms,error_code,error_message\n");
        for (WorkflowExecution e : rows) sb.append(String.join(",", e.getId().toString(), csv(names.get(e.getWorkflowId())), String.valueOf(e.getVersionNo()), csv(e.getTriggerType()),
                e.getStatus().name(), String.valueOf(e.isTestRun()), str(e.getCreatedAt()), str(e.getStartedAt()), str(e.getFinishedAt()),
                e.getDurationMs() == null ? "" : e.getDurationMs().toString(), csv(e.getErrorCode()), csv(e.getErrorMessage()))).append('\n');
        audit.recordOrg(orgId, me.userId(), me.deviceId(), "EXECUTIONS_EXPORTED", "organization", orgId.toString(), "SUCCESS", rows.size() + " rows");
        return sb.toString();
    }

    private PageResponse<ExecutionView> page(Page<WorkflowExecution> p) {
        Map<UUID, String> names = names(p.getContent());
        Map<UUID, UserRef> refs = directory.refs(p.getContent().stream().map(WorkflowExecution::getTriggeredBy).toList());
        return PageResponse.from(p, e -> view(e, names.get(e.getWorkflowId()), refs.get(e.getTriggeredBy())));
    }

    private Map<UUID, String> names(List<WorkflowExecution> list) {
        Map<UUID, String> names = new HashMap<>();
        workflows.findByIdIn(list.stream().map(WorkflowExecution::getWorkflowId).distinct().toList()).forEach(w -> names.put(w.getId(), w.getName()));
        return names;
    }

    private String workflowName(UUID id) {
        return workflows.findById(id).map(Workflow::getName).orElse(null);
    }

    public static ExecutionView view(WorkflowExecution e, String workflowName, UserRef by) {
        return new ExecutionView(e.getId(), e.getWorkflowId(), workflowName, e.getVersionNo(), e.getTriggerType(), e.getStatus(), e.isTestRun(), e.getErrorCode(),
                e.getErrorMessage(), e.getCreatedAt(), e.getStartedAt(), e.getFinishedAt(), e.getDurationMs(), e.getNodeCount(), e.getRetryOf(), by,
                // 23 Dec: a run sleeping in a Wait step
                e.getStatus() == ExecutionStatus.QUEUED && e.getResumeAt() != null && e.getResumeAt().isAfter(java.time.Instant.now()) ? e.getResumeAt() : null);
    }

    public static Specification<WorkflowExecution> spec(UUID orgId, Filter f) {
        return (r, q, cb) -> {
            List<jakarta.persistence.criteria.Predicate> p = new ArrayList<>();
            if (orgId != null) p.add(cb.equal(r.get("orgId"), orgId));
            if (f != null) {
                if (f.workflowId() != null) p.add(cb.equal(r.get("workflowId"), f.workflowId()));
                if (f.status() != null) p.add(cb.equal(r.get("status"), f.status()));
                if (f.from() != null) p.add(cb.greaterThanOrEqualTo(r.get("createdAt"), f.from()));
                if (f.to() != null) p.add(cb.lessThan(r.get("createdAt"), f.to()));
                if (f.trigger() != null && !f.trigger().isBlank()) p.add(cb.equal(r.get("triggerType"), f.trigger()));
                if (!Boolean.TRUE.equals(f.includeTests())) p.add(cb.isFalse(r.get("testRun")));
                if (Boolean.TRUE.equals(f.attention())) {
                    p.add(r.get("status").in(ExecutionStatus.FAILED, ExecutionStatus.TIMED_OUT));
                    var sub = q.subquery(UUID.class);
                    var later = sub.from(WorkflowExecution.class);
                    sub.select(later.get("id")).where(cb.equal(later.get("retryOf"), r.get("id")));
                    p.add(cb.not(cb.exists(sub)));
                }
            }
            return cb.and(p.toArray(new jakarta.persistence.criteria.Predicate[0]));
        };
    }

    private static String str(Instant i) { return i == null ? "" : i.toString(); }

    static String csv(String s) {
        if (s == null) return "";
        String v = s;
        if (!v.isEmpty() && "=+-@\t\r".indexOf(v.charAt(0)) >= 0) v = "'" + v;
        return "\"" + v.replace("\"", "\"\"").replace("\n", " ") + "\"";
    }
}
