package com.exiwave.connect.approval;

import com.exiwave.common.audit.AuditService;
import com.exiwave.common.events.DomainEvents;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.api.PageResponse;
import com.exiwave.connect.access.ConnectAccess;
import com.exiwave.connect.access.OrgContext;
import com.exiwave.connect.access.Permission;
import com.exiwave.connect.access.UserDirectory;
import com.exiwave.connect.domain.*;
import com.exiwave.connect.domain.ConnectEnums.*;
import com.exiwave.connect.engine.ExecutionContext;
import com.exiwave.connect.engine.ExecutionEngine;
import com.exiwave.connect.engine.NodeFailure;
import com.exiwave.connect.engine.NodeHandlers.NodeResult;
import com.exiwave.connect.workflow.Templates;
import com.exiwave.connect.workflow.WorkflowDefinition.Node;
import com.exiwave.common.security.AuthenticatedUser;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.*;

/**
 * Approval steps (G8). When a workflow reaches an Approval step, this creates the approval and its approvers and the
 * engine parks the execution (WAITING_APPROVAL: no worker, no open transaction). A final decision, or the deadline,
 * queues the execution again; it continues from its checkpoint and the step returns approved / rejected / expired.
 *
 * <p>Rules: approvers are active members of the organization (named people and/or everyone with a role, captured when the
 * approval is created); ANY = first approve or any reject decides, ALL = everyone approves or one reject decides; each
 * approver decides once (row lock + "decided once" check), may delegate to another member; the person who started the
 * run can't approve unless the step allows it. Every decision and delegation is audited; decisions are never changed.</p>
 */
@Service
public class ApprovalService {
    private static final Logger log = LoggerFactory.getLogger(ApprovalService.class);
    /** The step's result while it waits; the engine parks the execution instead of following a port. */
    public static final String WAIT_PORT = "__wait_approval";
    public static final String PUSH_TYPE = "connect.approval";

    public record ApproverView(UserRefView user, String decision, String comment, Instant decidedAt, UserRefView delegatedFrom) {}
    public record UserRefView(UUID id, String displayName, String phoneHint) {}
    public record ApprovalView(UUID id, UUID executionId, UUID workflowId, String workflowName, String nodeId, String title, String details, String mode,
                               String status, UserRefView requestedBy, Instant createdAt, Instant deadlineAt, Instant decidedAt, boolean escalated,
                               List<ApproverView> approvers, boolean canDecide) {}
    public record DecisionRequest(String decision, String comment) {}
    public record DelegateRequest(UUID userId, String comment) {}
    public record Counts(long mine, long pending) {}

    private final NamedParameterJdbcTemplate jdbc;
    private final ConnectRepositories.Members members;
    private final ConnectRepositories.Notifications notifications;
    private final ConnectRepositories.Workflows workflows;
    private final ConnectAccess access;
    private final UserDirectory directory;
    private final AuditService audit;
    private final ApplicationEventPublisher events;
    private final TransactionTemplate tx;
    private final Clock clock;

    public ApprovalService(NamedParameterJdbcTemplate jdbc, ConnectRepositories.Members members, ConnectRepositories.Notifications notifications,
                           ConnectRepositories.Workflows workflows, ConnectAccess access, UserDirectory directory, AuditService audit,
                           ApplicationEventPublisher events, PlatformTransactionManager txm, Clock clock) {
        this.jdbc = jdbc; this.members = members; this.notifications = notifications; this.workflows = workflows; this.access = access;
        this.directory = directory; this.audit = audit; this.events = events; this.tx = new TransactionTemplate(txm); this.clock = clock;
    }

    // ------------------------------------------------------------------ the step

    /** A test run's choice for approval steps: input {"_test": {"approvals": "APPROVE" | "REJECT" | "EXPIRE"}}. */
    static String testDecision(Object input) {
        if (input instanceof Map<?, ?> in && in.get("_test") instanceof Map<?, ?> t && t.get("approvals") != null) {
            String v = String.valueOf(t.get("approvals")).trim().toUpperCase(Locale.ROOT);
            if (Set.of("APPROVE", "REJECT", "EXPIRE").contains(v)) return v;
        }
        return "APPROVE";
    }

    /** Runs (or re-visits after a decision) an Approval step. */
    public NodeResult step(Node node, ExecutionContext ctx, Map<String, Object> vars) {
        if (ctx.isConversation()) throw new NodeFailure("NOT_IN_CHAT", "Approvals can't run inside a customer chat. Start a background workflow for them.", false);
        Map<String, Object> c = node.cfg();
        if (ctx.dryRun()) {   // test run: nobody is asked; the owner picks which way it goes (default approved)
            String pick = testDecision(vars.get("input"));
            String port = switch (pick) { case "REJECT" -> "rejected"; case "EXPIRE" -> "expired"; default -> "approved"; };
            return new NodeResult(port, Map.of("simulated", true, "decision", port.toUpperCase(Locale.ROOT),
                    "note", "Test run — nobody was asked; the " + port + " branch is followed."));
        }
        Optional<Map<String, Object>> existing = find(ctx.executionId(), node.id());
        if (existing.isPresent()) return resultOf(existing.get());

        String title = cut(Templates.str(c.get("title"), vars), 200);
        if (title == null || title.isBlank()) throw new NodeFailure("INVALID_CONFIG", "The approval needs a title.", false);
        String details = cut(Templates.str(c.get("details"), vars), 2000);
        String mode = "ALL".equals(String.valueOf(c.get("mode"))) ? "ALL" : "ANY";
        boolean allowSelf = Boolean.TRUE.equals(c.get("allowSelfApproval")) || "true".equals(String.valueOf(c.get("allowSelfApproval")));
        Set<UUID> approvers = approversFor(ctx.orgId(), c);
        if (!allowSelf && ctx.execution().getTriggeredBy() != null && approvers.size() > 1) approvers.remove(ctx.execution().getTriggeredBy());
        if (approvers.isEmpty()) throw new NodeFailure("NO_APPROVERS", "Nobody in the organization can approve this step (check the approvers and role).", false);
        Instant now = clock.instant();
        int hours = clamp(intOf(c.get("deadlineHours"), 72), 1, 720);
        Integer esc = intOf(c.get("escalateAfterHours"), null);
        Instant deadline = now.plus(Duration.ofHours(hours));
        Instant escalateAt = esc == null || esc <= 0 || esc >= hours ? null : now.plus(Duration.ofHours(esc));
        UUID id = UUID.randomUUID();
        Boolean created = tx.execute(s -> {
            try {
                jdbc.update("insert into connect_approval (id, org_id, execution_id, workflow_id, node_id, title, details, mode, status, requested_by, allow_self, deadline_at, escalate_at, created_at) "
                        + "values (:id, :org, :ex, :wf, :node, :title, :details, :mode, 'PENDING', :by, :self, :deadline, :esc, :now)", new MapSqlParameterSource()
                        .addValue("id", id).addValue("org", ctx.orgId()).addValue("ex", ctx.executionId()).addValue("wf", ctx.execution().getWorkflowId())
                        .addValue("node", node.id()).addValue("title", title).addValue("details", details).addValue("mode", mode)
                        .addValue("by", ctx.execution().getTriggeredBy()).addValue("self", allowSelf).addValue("deadline", ts(deadline))
                        .addValue("esc", escalateAt == null ? null : ts(escalateAt)).addValue("now", ts(now)));
            } catch (DuplicateKeyException e) {
                return false; // created by an earlier attempt of this step
            }
            for (UUID u : approvers)
                jdbc.update("insert into connect_approval_approver (approval_id, user_id, created_at) values (:a, :u, :now)",
                        Map.of("a", id, "u", u, "now", ts(now)));
            return true;
        });
        if (Boolean.TRUE.equals(created)) {
            for (UUID u : approvers) notify(ctx.orgId(), u, id, ctx.executionId(), "Approval needed: " + title, details == null ? "Open ExiWave Connect → Approvals to decide." : details);
            audit.recordOrg(ctx.orgId(), ctx.execution().getTriggeredBy(), null, "APPROVAL_REQUESTED", "approval", id.toString(), "SUCCESS",
                    approvers.size() + " approver(s), " + mode + ", deadline " + deadline);
        }
        return resultOf(find(ctx.executionId(), node.id()).orElseThrow());
    }

    /** True while the approval for this step still waits for a decision (the engine re-checks after parking). */
    public boolean pending(UUID executionId, String nodeId) {
        return find(executionId, nodeId).map(a -> "PENDING".equals(a.get("status"))).orElse(false);
    }

    private NodeResult resultOf(Map<String, Object> a) {
        String status = String.valueOf(a.get("status"));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("approvalId", String.valueOf(a.get("id")));
        out.put("decision", status);
        if (!"PENDING".equals(status)) {
            List<Map<String, Object>> rows = jdbc.queryForList("select user_id, decision, comment from connect_approval_approver where approval_id = :a and decision in ('APPROVED','REJECTED') order by decided_at",
                    Map.of("a", a.get("id")));
            out.put("decidedBy", rows.stream().map(r -> String.valueOf(r.get("user_id"))).toList());
            out.put("comments", rows.stream().map(r -> r.get("comment") == null ? "" : String.valueOf(r.get("comment"))).toList());
        }
        return switch (status) {
            case "PENDING" -> new NodeResult(WAIT_PORT, out);
            case "APPROVED" -> new NodeResult("approved", out);
            case "REJECTED" -> new NodeResult("rejected", out);
            case "EXPIRED" -> new NodeResult("expired", out);
            default -> throw new NodeFailure("APPROVAL_CANCELLED", "The approval was cancelled.", false);
        };
    }

    private Set<UUID> approversFor(UUID orgId, Map<String, Object> c) {
        Set<UUID> out = new LinkedHashSet<>();
        if (c.get("approvers") instanceof List<?> l) for (Object o : l) {
            try {
                UUID u = UUID.fromString(String.valueOf(o).trim());
                members.findByOrgIdAndUserId(orgId, u).filter(m -> m.getStatus() == MemberStatus.ACTIVE).ifPresent(m -> out.add(u));
            } catch (IllegalArgumentException ignored) { /* not a user id */ }
        }
        Object role = c.get("approverRole");
        if (role != null && !String.valueOf(role).isBlank()) {
            try {
                for (OrgMember m : members.findByOrgIdAndStatusAndRole(orgId, MemberStatus.ACTIVE, OrgRole.valueOf(String.valueOf(role)))) out.add(m.getUserId());
            } catch (IllegalArgumentException ignored) { /* unknown role: validator reports it */ }
        }
        if (out.size() > 50) throw new NodeFailure("TOO_MANY_APPROVERS", "An approval can have at most 50 approvers.", false);
        return out;
    }

    private void notify(UUID orgId, UUID userId, UUID approvalId, UUID executionId, String subject, String body) {
        try {
            ConnectNotification n = ConnectNotification.create().setOrgId(orgId).setChannel(NotificationChannel.IN_APP).setRecipient(userId.toString())
                    .setRecipientUserId(userId).setSubject(cut(subject, 200)).setBody(cut(body, 2000)).setExecutionId(executionId)
                    .setNodeId("approval:" + approvalId.toString().substring(0, 8) + ":" + userId.toString().substring(0, 8))
                    .setStatus(NotificationStatus.SENT).setDetail("Approval request").setCreatedAt(clock.instant());
            notifications.save(n);
            Map<String, String> data = new LinkedHashMap<>();
            data.put("title", cut(subject, 120));
            data.put("orgId", orgId.toString());
            data.put("approvalId", approvalId.toString());
            events.publishEvent(new DomainEvents.PushRequested(userId, null, PUSH_TYPE, "approval:" + approvalId + ":" + userId, data, true, false));
        } catch (RuntimeException e) {
            // a failed notification never blocks the approval: it is listed under Approvals regardless
            log.warn("approval {} notification to {} failed: {}", approvalId, userId, e.toString());
        }
    }

    // ------------------------------------------------------------------ decisions

    @Transactional
    public ApprovalView decide(AuthenticatedUser me, UUID orgId, UUID approvalId, DecisionRequest req) {
        OrgContext ctx = access.require(me, orgId, Permission.WORKFLOW_VIEW);
        String decision = req == null || req.decision() == null ? "" : req.decision().trim().toUpperCase(Locale.ROOT);
        if (!decision.equals("APPROVE") && !decision.equals("REJECT")) throw ApiException.badRequest("Decision must be APPROVE or REJECT.");
        String comment = req.comment() == null ? null : cut(req.comment().trim(), 1000);
        if (decision.equals("REJECT") && (comment == null || comment.isBlank())) throw ApiException.badRequest("Say why you reject it (a short comment).");
        Map<String, Object> a = lockApproval(ctx.orgId(), approvalId);
        Instant now = clock.instant();
        requirePending(a, now);
        Map<String, Object> mine = approverRow(approvalId, me.userId());
        if (mine.get("decision") != null) throw ApiException.conflict("You already decided on this approval.");
        if (!Boolean.TRUE.equals(a.get("allow_self")) && me.userId().equals(a.get("requested_by")))
            throw ApiException.forbidden("You started this request, so you can't approve it yourself.");
        String stored = decision.equals("APPROVE") ? "APPROVED" : "REJECTED";
        int n = jdbc.update("update connect_approval_approver set decision = :d, comment = :c, decided_at = :now where approval_id = :a and user_id = :u and decision is null",
                new MapSqlParameterSource().addValue("d", stored).addValue("c", comment).addValue("now", ts(now)).addValue("a", approvalId).addValue("u", me.userId()));
        if (n != 1) throw ApiException.conflict("You already decided on this approval.");
        audit.recordOrg(ctx.orgId(), me.userId(), me.deviceId(), "APPROVAL_" + stored, "approval", approvalId.toString(), "SUCCESS", comment == null ? null : cut(comment, 200));
        String outcome = outcome(String.valueOf(a.get("mode")), approvalId, stored);
        if (outcome != null) close(a, outcome, now);
        return view(ctx, find(approvalId).orElseThrow());
    }

    @Transactional
    public ApprovalView delegate(AuthenticatedUser me, UUID orgId, UUID approvalId, DelegateRequest req) {
        OrgContext ctx = access.require(me, orgId, Permission.WORKFLOW_VIEW);
        if (req == null || req.userId() == null) throw ApiException.badRequest("Choose who should decide instead.");
        Map<String, Object> a = lockApproval(ctx.orgId(), approvalId);
        requirePending(a, clock.instant());
        boolean admin = ctx.can(Permission.MEMBERS_MANAGE);
        Map<String, Object> mine = jdbc.queryForList("select * from connect_approval_approver where approval_id = :a and user_id = :u", Map.of("a", approvalId, "u", me.userId()))
                .stream().findFirst().orElse(null);
        if ((mine == null || mine.get("decision") != null) && !admin) throw ApiException.forbidden("Only a pending approver or an admin can hand this approval to someone else.");
        UUID to = req.userId();
        if (to.equals(me.userId())) throw ApiException.badRequest("Choose someone else.");
        members.findByOrgIdAndUserId(ctx.orgId(), to).filter(m -> m.getStatus() == MemberStatus.ACTIVE)
                .orElseThrow(() -> ApiException.badRequest("That person isn't an active member of this organization."));
        if (to.equals(a.get("requested_by")) && !Boolean.TRUE.equals(a.get("allow_self"))) throw ApiException.badRequest("The person who started the request can't approve it.");
        boolean already = !jdbc.queryForList("select 1 from connect_approval_approver where approval_id = :a and user_id = :u", Map.of("a", approvalId, "u", to)).isEmpty();
        if (already) throw ApiException.conflict("That person is already an approver.");
        Instant now = clock.instant();
        String comment = req.comment() == null ? null : cut(req.comment().trim(), 1000);
        if (mine != null && mine.get("decision") == null)
            jdbc.update("update connect_approval_approver set decision = 'DELEGATED', comment = :c, decided_at = :now where approval_id = :a and user_id = :u and decision is null",
                    new MapSqlParameterSource().addValue("c", comment).addValue("now", ts(now)).addValue("a", approvalId).addValue("u", me.userId()));
        jdbc.update("insert into connect_approval_approver (approval_id, user_id, delegated_from, created_at) values (:a, :u, :f, :now)",
                Map.of("a", approvalId, "u", to, "f", me.userId(), "now", ts(now)));
        audit.recordOrg(ctx.orgId(), me.userId(), me.deviceId(), "APPROVAL_DELEGATED", "approval", approvalId.toString(), "SUCCESS", "to " + to);
        notify(ctx.orgId(), to, approvalId, (UUID) a.get("execution_id"), "Approval handed to you: " + a.get("title"),
                comment == null || comment.isBlank() ? "Open ExiWave Connect → Approvals to decide." : comment);
        return view(ctx, find(approvalId).orElseThrow());
    }

    /** null = still open; otherwise the approval's final status. A rejection always decides. */
    String outcome(String mode, UUID approvalId, String latest) {
        if (latest.equals("REJECTED")) return "REJECTED";
        if (mode.equals("ANY")) return "APPROVED";
        Long open = jdbc.queryForObject("select count(*) from connect_approval_approver where approval_id = :a and decision is null", Map.of("a", approvalId), Long.class);
        return open != null && open == 0 ? "APPROVED" : null;
    }

    private void close(Map<String, Object> a, String status, Instant now) {
        jdbc.update("update connect_approval set status = :s, decided_at = :now where id = :id and status = 'PENDING'",
                Map.of("s", status, "now", ts(now), "id", a.get("id")));
        requeue((UUID) a.get("execution_id"));
    }

    /** The parked execution continues (from its checkpoint) once the transaction commits. */
    private void requeue(UUID executionId) {
        int n = jdbc.update("update workflow_execution set status = 'QUEUED' where id = :id and status = 'WAITING_APPROVAL'", Map.of("id", executionId));
        if (n > 0) events.publishEvent(new ExecutionEngine.ExecutionQueued(executionId));
    }

    /** Called by the engine right after parking: a decision that arrived meanwhile must not be lost. */
    public void requeueIfDecided(UUID executionId, String nodeId) {
        if (!pending(executionId, nodeId)) requeue(executionId);
    }

    /** The execution was cancelled: its open approvals end too. */
    public void cancelFor(UUID executionId) {
        jdbc.update("update connect_approval set status = 'CANCELLED', decided_at = :now where execution_id = :ex and status = 'PENDING'",
                Map.of("now", ts(clock.instant()), "ex", executionId));
    }

    private Map<String, Object> lockApproval(UUID orgId, UUID id) {
        return jdbc.queryForList("select * from connect_approval where id = :id and org_id = :org for update", Map.of("id", id, "org", orgId))
                .stream().findFirst().orElseThrow(() -> ApiException.notFound("Approval"));
    }

    private void requirePending(Map<String, Object> a, Instant now) {
        String status = String.valueOf(a.get("status"));
        if (!status.equals("PENDING")) throw ApiException.conflict("This approval was already " + status.toLowerCase(Locale.ROOT) + ".");
        if (toInstant(a.get("deadline_at")).isBefore(now)) throw ApiException.conflict("This approval has expired.");
    }

    private Map<String, Object> approverRow(UUID approvalId, UUID userId) {
        return jdbc.queryForList("select * from connect_approval_approver where approval_id = :a and user_id = :u", Map.of("a", approvalId, "u", userId))
                .stream().findFirst().orElseThrow(() -> ApiException.forbidden("You are not an approver of this request."));
    }

    // ------------------------------------------------------------------ deadlines and escalation

    /** Expired approvals take the 'expired' branch; due escalations remind owners and admins once. */
    @Scheduled(fixedDelayString = "PT30S", initialDelayString = "PT20S")
    public void sweep() {
        Instant now = clock.instant();
        try {
            for (Map<String, Object> a : jdbc.queryForList("select * from connect_approval where status = 'PENDING' and deadline_at < :now limit 100", Map.of("now", ts(now)))) {
                tx.executeWithoutResult(s -> {
                    int n = jdbc.update("update connect_approval set status = 'EXPIRED', decided_at = :now where id = :id and status = 'PENDING'", Map.of("now", ts(now), "id", a.get("id")));
                    if (n == 1) {
                        audit.recordOrg((UUID) a.get("org_id"), null, null, "APPROVAL_EXPIRED", "approval", String.valueOf(a.get("id")), "SUCCESS", null);
                        requeue((UUID) a.get("execution_id"));
                    }
                });
            }
            for (Map<String, Object> a : jdbc.queryForList("select * from connect_approval where status = 'PENDING' and escalate_at < :now and escalated_at is null limit 100", Map.of("now", ts(now)))) {
                int n = jdbc.update("update connect_approval set escalated_at = :now where id = :id and escalated_at is null", Map.of("now", ts(now), "id", a.get("id")));
                if (n != 1) continue;
                UUID org = (UUID) a.get("org_id");
                Set<UUID> heads = new LinkedHashSet<>();
                for (OrgRole r : List.of(OrgRole.ORG_OWNER, OrgRole.ORG_ADMIN)) members.findByOrgIdAndStatusAndRole(org, MemberStatus.ACTIVE, r).forEach(m -> heads.add(m.getUserId()));
                for (UUID u : heads) notify(org, u, (UUID) a.get("id"), (UUID) a.get("execution_id"), "Approval still waiting: " + a.get("title"),
                        "Nobody has decided yet. It expires at " + toInstant(a.get("deadline_at")) + ". You can decide or hand it to someone under Approvals.");
                audit.recordOrg(org, null, null, "APPROVAL_ESCALATED", "approval", String.valueOf(a.get("id")), "SUCCESS", heads.size() + " notified");
            }
        } catch (RuntimeException e) {
            log.warn("approval sweep failed: {}", e.toString());
        }
    }

    // ------------------------------------------------------------------ reading

    /** scope: mine (waiting for me), pending (all open), history (decided, expired, cancelled), all. */
    public PageResponse<ApprovalView> list(AuthenticatedUser me, UUID orgId, String scope, int page, int size) {
        OrgContext ctx = access.require(me, orgId, Permission.WORKFLOW_VIEW);
        String s = scope == null ? "mine" : scope;
        if (!s.equals("mine") && !ctx.can(Permission.EXECUTION_VIEW)) throw ApiException.forbidden("You can only see approvals that wait for you.");
        String where = switch (s) {
            case "mine" -> "a.status = 'PENDING' and exists (select 1 from connect_approval_approver p where p.approval_id = a.id and p.user_id = :me and p.decision is null)";
            case "pending" -> "a.status = 'PENDING'";
            case "history" -> "a.status <> 'PENDING'";
            default -> "true";
        };
        int sz = Math.min(Math.max(size, 1), 100), pg = Math.max(page, 0);
        MapSqlParameterSource p = new MapSqlParameterSource().addValue("org", ctx.orgId()).addValue("me", me.userId()).addValue("lim", sz).addValue("off", pg * sz);
        Long total = jdbc.queryForObject("select count(*) from connect_approval a where a.org_id = :org and " + where, p, Long.class);
        List<ApprovalView> items = jdbc.queryForList("select * from connect_approval a where a.org_id = :org and " + where + " order by a.created_at desc limit :lim offset :off", p)
                .stream().map(a -> view(ctx, a)).toList();
        long t = total == null ? 0 : total;
        int pages = (int) Math.ceil(t / (double) sz);
        return new PageResponse<>(items, pg, sz, t, pages, pg + 1 < pages);
    }

    public Counts counts(AuthenticatedUser me, UUID orgId) {
        OrgContext ctx = access.require(me, orgId, Permission.WORKFLOW_VIEW);
        Long mine = jdbc.queryForObject("select count(*) from connect_approval a join connect_approval_approver p on p.approval_id = a.id "
                + "where a.org_id = :org and a.status = 'PENDING' and p.user_id = :me and p.decision is null", Map.of("org", ctx.orgId(), "me", me.userId()), Long.class);
        Long all = ctx.can(Permission.EXECUTION_VIEW) ? jdbc.queryForObject("select count(*) from connect_approval where org_id = :org and status = 'PENDING'", Map.of("org", ctx.orgId()), Long.class) : 0L;
        return new Counts(mine == null ? 0 : mine, all == null ? 0 : all);
    }

    public ApprovalView get(AuthenticatedUser me, UUID orgId, UUID id) {
        OrgContext ctx = access.require(me, orgId, Permission.WORKFLOW_VIEW);
        Map<String, Object> a = find(id).filter(x -> ctx.orgId().equals(x.get("org_id"))).orElseThrow(() -> ApiException.notFound("Approval"));
        boolean mineToo = !jdbc.queryForList("select 1 from connect_approval_approver where approval_id = :a and user_id = :u", Map.of("a", id, "u", me.userId())).isEmpty();
        if (!mineToo && !ctx.can(Permission.EXECUTION_VIEW)) throw ApiException.notFound("Approval");
        return view(ctx, a);
    }

    private ApprovalView view(OrgContext ctx, Map<String, Object> a) {
        UUID id = (UUID) a.get("id");
        List<Map<String, Object>> rows = jdbc.queryForList("select * from connect_approval_approver where approval_id = :a order by created_at, user_id", Map.of("a", id));
        Set<UUID> ids = new HashSet<>();
        rows.forEach(r -> { ids.add((UUID) r.get("user_id")); if (r.get("delegated_from") != null) ids.add((UUID) r.get("delegated_from")); });
        if (a.get("requested_by") != null) ids.add((UUID) a.get("requested_by"));
        var refs = directory.refs(ids);
        java.util.function.Function<Object, UserRefView> ref = o -> {
            if (o == null) return null;
            var r = refs.get((UUID) o);
            return r == null ? new UserRefView((UUID) o, "ExiWave user", null) : new UserRefView(r.userId(), r.displayName(), r.phoneHint());
        };
        boolean pending = "PENDING".equals(a.get("status"));
        boolean canDecide = pending && rows.stream().anyMatch(r -> ctx.userId().equals(r.get("user_id")) && r.get("decision") == null)
                && (Boolean.TRUE.equals(a.get("allow_self")) || !ctx.userId().equals(a.get("requested_by")));
        String wfName = workflows.findById((UUID) a.get("workflow_id")).map(Workflow::getName).orElse("Workflow");
        return new ApprovalView(id, (UUID) a.get("execution_id"), (UUID) a.get("workflow_id"), wfName, String.valueOf(a.get("node_id")),
                String.valueOf(a.get("title")), (String) a.get("details"), String.valueOf(a.get("mode")), String.valueOf(a.get("status")),
                ref.apply(a.get("requested_by")), toInstant(a.get("created_at")), toInstant(a.get("deadline_at")), toInstantOrNull(a.get("decided_at")),
                a.get("escalated_at") != null,
                rows.stream().map(r -> new ApproverView(ref.apply(r.get("user_id")), (String) r.get("decision"), (String) r.get("comment"),
                        toInstantOrNull(r.get("decided_at")), ref.apply(r.get("delegated_from")))).toList(), canDecide);
    }

    private Optional<Map<String, Object>> find(UUID executionId, String nodeId) {
        return jdbc.queryForList("select * from connect_approval where execution_id = :ex and node_id = :n", Map.of("ex", executionId, "n", nodeId)).stream().findFirst();
    }

    private Optional<Map<String, Object>> find(UUID id) {
        return jdbc.queryForList("select * from connect_approval where id = :id", Map.of("id", id)).stream().findFirst();
    }

    // ------------------------------------------------------------------ helpers
    private static Timestamp ts(Instant i) { return Timestamp.from(i); }
    private static Instant toInstant(Object o) { return o instanceof Timestamp t ? t.toInstant() : o instanceof java.time.OffsetDateTime d ? d.toInstant() : (Instant) o; }
    private static Instant toInstantOrNull(Object o) { return o == null ? null : toInstant(o); }
    private static String cut(String s, int max) { return s == null ? null : s.length() <= max ? s : s.substring(0, max); }
    private static int clamp(Integer v, int lo, int hi) { return v == null ? hi : Math.max(lo, Math.min(hi, v)); }
    private static Integer intOf(Object v, Integer dflt) {
        if (v instanceof Number n) return n.intValue();
        if (v != null && String.valueOf(v).trim().matches("-?\\d{1,6}")) return Integer.valueOf(String.valueOf(v).trim());
        return dflt;
    }
}
