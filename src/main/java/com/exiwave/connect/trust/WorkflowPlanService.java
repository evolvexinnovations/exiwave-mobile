package com.exiwave.connect.trust;

import com.exiwave.common.audit.AuditService;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.connect.access.ConnectAccess;
import com.exiwave.connect.access.OrgContext;
import com.exiwave.connect.access.Permission;
import com.exiwave.connect.domain.BusinessAccount;
import com.exiwave.connect.domain.ConnectEnums.WorkflowStatus;
import com.exiwave.connect.domain.ConnectRepositories;
import com.exiwave.connect.domain.Workflow;
import com.exiwave.connect.pricing.PricingService;
import com.exiwave.connect.pricing.PricingService.Band;
import com.exiwave.connect.pricing.PricingService.Size;
import com.exiwave.connect.trust.TrustDtos.*;
import com.exiwave.connect.workflow.WorkflowDefinition;
import com.exiwave.connect.workflow.WorkflowService;
import io.micrometer.core.instrument.MeterRegistry;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.*;

/**
 * Pricing v2: every live workflow pays its own month, priced by its size band ({@link PricingService}). Owners can pay
 * only once the business has its tick and verification subscription. The band is that of the bigger of the live version
 * and the unpublished draft (what will go live); a bigger version during a paid month costs only the difference for the
 * rest of that month. Renewing continues from the old end date, also during the grace period. Amounts always come from
 * the server's prices; a payment counts once (checkout signature or signed webhook, whichever is first).
 */
@Service
public class WorkflowPlanService {
    static final Duration RENEW_WINDOW = Duration.ofDays(7);
    static final Duration MAX_AHEAD = Duration.ofDays(40);

    private final ConnectRepositories.Workflows workflows;
    private final ConnectRepositories.Versions versions;
    private final ConnectRepositories.BusinessAccounts accounts;
    private final TrustRepositories.Payments payments;
    private final PricingService pricing;
    private final TrustGate gate;
    private final RazorpayGateway razorpay;
    private final BusinessVerificationService verification;
    private final ConnectAccess access;
    private final AuditService audit;
    private final RateLimiter rateLimiter;
    private final MeterRegistry metrics;
    private final TrustProperties props;
    private final Clock clock;
    @org.springframework.beans.factory.annotation.Autowired private ConnectSettings settings;

    public WorkflowPlanService(ConnectRepositories.Workflows workflows, ConnectRepositories.Versions versions, ConnectRepositories.BusinessAccounts accounts,
                               TrustRepositories.Payments payments, PricingService pricing, TrustGate gate, RazorpayGateway razorpay,
                               BusinessVerificationService verification, ConnectAccess access, AuditService audit, RateLimiter rateLimiter,
                               MeterRegistry metrics, TrustProperties props, Clock clock) {
        this.workflows = workflows; this.versions = versions; this.accounts = accounts; this.payments = payments; this.pricing = pricing;
        this.gate = gate; this.razorpay = razorpay; this.verification = verification; this.access = access; this.audit = audit;
        this.rateLimiter = rateLimiter; this.metrics = metrics; this.props = props; this.clock = clock;
    }

    /** What the owner would pay for: the bigger of the live version and the unpublished draft. */
    Size requiredSize(Workflow w) {
        Size draft = pricing.size(WorkflowService.definition(w.getDraftDefinition()));
        if (w.getCurrentVersionId() == null) return draft;
        Size live = versions.findById(w.getCurrentVersionId()).map(v -> pricing.size(WorkflowService.definition(v.getDefinition()))).orElse(draft);
        if (!w.isDraftDirty()) return live;
        return draft.band().level() >= live.band().level() ? draft : live;
    }

    record Quote(String next, long amount, Band band, Band paid) {}

    Quote quote(Workflow w, Size size, Instant now) {
        Band need = size.band();
        Band paid = pricing.band(w.getPlanBand()).orElse(null);
        Instant exp = w.getPlanExpiresAt();
        if (exp == null || !gate.live(exp, now)) return new Quote("PAY", need.amountPaise(), need, paid);
        if (exp.isAfter(now) && (paid == null || paid.level() < need.level()))
            return new Quote("UPGRADE", Math.max(0, need.amountPaise() - (paid == null ? 0 : paid.amountPaise())), need, paid);
        if (!exp.isAfter(now.plus(RENEW_WINDOW))) return new Quote("RENEW", need.amountPaise(), need, paid);
        return new Quote("NONE", 0, need, paid);
    }

    /** Can this organization pay for workflows right now? Null = yes. */
    String cannotPay(OrgContext ctx, Workflow w, Instant now) {
        if (!ctx.permissions().contains(Permission.ORG_MANAGE)) return "Only organization owners and admins can pay for workflows.";
        if (w.getStatus() == WorkflowStatus.ARCHIVED) return "Archived workflows can't be paid for.";
        List<String> business = w.getBusinessAccountId() != null
                ? accounts.findById(w.getBusinessAccountId()).map(b -> gate.blockers(b, now)).orElse(List.of("The business account no longer exists."))
                : gate.orgBlockers(ctx.orgId(), now);
        if (!business.isEmpty()) return "First: " + String.join(" ", business);
        if (w.getPlanExpiresAt() != null && w.getPlanExpiresAt().isAfter(now.plus(MAX_AHEAD)))
            return "This workflow is already paid well ahead. You can renew closer to the end date.";
        return null;
    }

    @Transactional(readOnly = true)
    public WorkflowPlanView view(AuthenticatedUser me, UUID orgId, UUID workflowId) {
        OrgContext ctx = access.require(me, orgId, Permission.WORKFLOW_VIEW);
        return view(ctx, load(ctx, workflowId));
    }

    private WorkflowPlanView view(OrgContext ctx, Workflow w) {
        Instant now = clock.instant();
        Size size = requiredSize(w);
        Quote q = quote(w, size, now);
        String cannot = cannotPay(ctx, w, now);
        boolean manage = ctx.permissions().contains(Permission.ORG_MANAGE);
        Instant exp = w.getPlanExpiresAt();
        return new WorkflowPlanView(w.getId(), w.getName(), size.steps(), size.heavySteps(), size.units(), q.band().code(), q.band().label(),
                q.band().amountPaise(), q.band().price(), q.paid() == null ? null : q.paid().code(), q.paid() == null ? null : q.paid().label(), exp,
                gate.live(exp, now), gate.inGrace(exp, now), exp == null ? null : exp.plus(gate.grace()), q.next(),
                "NONE".equals(q.next()) ? q.band().amountPaise() : q.amount(), cannot == null, cannot, gate.enforced(), razorpay.configured(),
                razorpay.configured() ? razorpay.keyId() : null,
                manage ? payments.findByWorkflowIdOrderByCreatedAtDesc(w.getId()).stream().limit(12).map(PlanService::view).toList() : List.of(),
                manage && cannot == null && exp == null ? trialDaysFor(ctx.orgId()) : 0);
    }

    /** Starts a Razorpay order for this workflow: an upgrade when one is due, otherwise the next month. */
    @Transactional
    public OrderView createOrder(AuthenticatedUser me, UUID orgId, UUID workflowId) {
        rateLimiter.check("plan:order:" + me.userId(), 20, Duration.ofHours(1));
        OrgContext ctx = access.require(me, orgId, Permission.ORG_MANAGE);
        Workflow w = load(ctx, workflowId);
        Instant now = clock.instant();
        String cannot = cannotPay(ctx, w, now);
        if (cannot != null) throw ApiException.invalidState(cannot);
        Size size = requiredSize(w);
        Quote q = quote(w, size, now);
        boolean upgrade = "UPGRADE".equals(q.next());
        long amount = upgrade ? q.amount() : q.band().amountPaise();
        String purpose = upgrade ? "WORKFLOW_UPGRADE" : "WORKFLOW";
        if (amount <= 0) {   // e.g. prices changed so the bigger band costs no more: move up without a payment
            TrustRecords.Payment free = payments.save(new TrustRecords.Payment(ctx.orgId(), w.getBusinessAccountId(), "MONTHLY", 0, props.currency(),
                    "COMPLIMENTARY", null, me.userId(), "no difference to pay", now).forWorkflow(purpose, w.getId(), q.band().code()));
            applyPaid(free, null, me.userId(), "zero-amount");
            return new OrderView(free.getId(), null, 0, props.currency(), null, w.getName(), "Nothing to pay");
        }
        RazorpayGateway.Order order = razorpay.createOrder(amount, props.currency(), "wf-" + w.getId().toString().substring(0, 8) + "-" + now.getEpochSecond(),
                Map.of("workflowId", w.getId().toString(), "orgId", ctx.orgId().toString(), "band", q.band().code(), "purpose", purpose));
        TrustRecords.Payment p = payments.save(new TrustRecords.Payment(ctx.orgId(), w.getBusinessAccountId(), "MONTHLY", amount, props.currency(), "RAZORPAY",
                order.id(), me.userId(), null, now).forWorkflow(purpose, w.getId(), q.band().code()));
        audit.recordOrg(ctx.orgId(), me.userId(), me.deviceId(), "WORKFLOW_PLAN_ORDER_CREATED", "workflow", w.getId().toString(), "SUCCESS",
                purpose + " " + q.band().code() + " " + amount);
        String what = upgrade ? "upgrade to " + q.band().label() + " for this month" : q.band().label() + " — 1 month";
        return new OrderView(p.getId(), order.id(), amount, props.currency(), razorpay.keyId(), w.getName(), "ExiWave workflow \"" + trim(w.getName(), 60) + "\": " + what);
    }

    @Transactional
    public WorkflowPlanView confirm(AuthenticatedUser me, UUID orgId, UUID workflowId, ConfirmPayment req) {
        OrgContext ctx = access.require(me, orgId, Permission.ORG_MANAGE);
        Workflow w = load(ctx, workflowId);
        TrustRecords.Payment p = payments.findByProviderOrderId(req.orderId()).filter(x -> w.getId().equals(x.getWorkflowId()))
                .orElseThrow(() -> ApiException.notFound("Payment"));
        if (!razorpay.paymentSignatureValid(req.orderId(), req.paymentId(), req.signature())) {
            audit.recordOrg(ctx.orgId(), me.userId(), me.deviceId(), "WORKFLOW_PLAN_PAYMENT_REJECTED", "workflow", w.getId().toString(), "DENIED", "bad signature");
            metrics.counter("exiwave.connect.trust.payments", "outcome", "bad_signature").increment();
            throw ApiException.badRequest("We couldn't confirm this payment. If money was taken, it will be confirmed automatically within a few minutes.");
        }
        applyPaid(p, req.paymentId(), me.userId(), "checkout");
        return view(ctx, workflows.findById(w.getId()).orElseThrow());
    }

    /** 23 Dec (workflow audit F8): days of free trial this organization's workflow can start (0 = none: off, or already used). */
    int trialDaysFor(UUID orgId) {
        int days = settings.workflowTrialDays();
        return days > 0 && gate.enforced() && !payments.existsByOrgIdAndProvider(orgId, "TRIAL") ? days : 0;
    }

    /** Starts the organization's one free trial on a workflow that has never been paid for. Audited. */
    @Transactional
    public WorkflowPlanView startTrial(AuthenticatedUser me, UUID orgId, UUID workflowId) {
        OrgContext ctx = access.require(me, orgId, Permission.ORG_MANAGE);
        Workflow w = load(ctx, workflowId);
        Instant now = clock.instant();
        String cannot = cannotPay(ctx, w, now);
        if (cannot != null) throw ApiException.invalidState(cannot);
        if (w.getPlanExpiresAt() != null) throw ApiException.invalidState("This workflow has already been paid for, so it can't start a trial.");
        int days = trialDaysFor(ctx.orgId());
        if (days <= 0) throw ApiException.invalidState("There's no free trial available for this organization.");
        Band band = requiredSize(w).band();
        Instant end = now.plus(Duration.ofDays(days));
        TrustRecords.Payment p = payments.save(new TrustRecords.Payment(ctx.orgId(), w.getBusinessAccountId(), "MONTHLY", 0, props.currency(), "TRIAL",
                null, me.userId(), "Free trial, " + days + " days", now).forWorkflow("WORKFLOW", w.getId(), band.code()));
        p.paid(null, now, end, now);
        payments.saveAndFlush(p);
        w.setPlan(band.code(), end);
        w.setUpdatedAt(now);
        workflows.save(w);
        audit.recordOrg(ctx.orgId(), me.userId(), me.deviceId(), "WORKFLOW_TRIAL_STARTED", "workflow", w.getId().toString(), "SUCCESS", days + " days, " + band.code());
        metrics.counter("exiwave.connect.trust.trials").increment();
        return view(ctx, workflows.findById(w.getId()).orElseThrow());
    }

    /** Super administrators: months without payment (pilots, public bodies). Audited. */
    @Transactional
    public WorkflowPlanView complimentary(AuthenticatedUser me, UUID workflowId, WorkflowComplimentary req) {
        access.requireSuperAdmin(me);
        Workflow w = workflows.findById(workflowId).orElseThrow(() -> ApiException.notFound("Workflow"));
        Instant now = clock.instant();
        Band band = requiredSize(w).band();
        for (int i = 0; i < req.months(); i++) {
            TrustRecords.Payment p = payments.save(new TrustRecords.Payment(w.getOrgId(), w.getBusinessAccountId(), "MONTHLY", 0, props.currency(), "COMPLIMENTARY",
                    null, me.userId(), req.reason().trim(), now).forWorkflow("WORKFLOW", w.getId(), band.code()));
            applyPaid(p, null, me.userId(), "complimentary");
        }
        OrgContext ctx = access.require(me, w.getOrgId(), Permission.WORKFLOW_VIEW);
        return view(ctx, workflows.findById(w.getId()).orElseThrow());
    }

    /** Idempotent: a payment that is already PAID does nothing. Called for checkout, webhook and complimentary months. */
    @Transactional
    public boolean applyPaid(TrustRecords.Payment p, String paymentId, UUID actor, String via) {
        if ("PAID".equals(p.getStatus())) return false;
        Workflow w = p.getWorkflowId() == null ? null : workflows.findById(p.getWorkflowId()).orElse(null);
        Instant now = clock.instant();
        if (w == null) {   // the workflow was deleted meanwhile; keep the money trail
            p.paid(paymentId, now, now, now);
            payments.saveAndFlush(p);
            audit.recordOrg(p.getOrgId(), actor, null, "WORKFLOW_PLAN_PAID_ORPHAN", "payment", p.getId().toString(), "SUCCESS", via);
            return true;
        }
        Instant start, end;
        if ("WORKFLOW_UPGRADE".equals(p.getPurpose())) {
            start = now;
            end = w.getPlanExpiresAt() != null && w.getPlanExpiresAt().isAfter(now) ? w.getPlanExpiresAt() : now;
            w.setPlanBand(p.getBand());
        } else {
            start = gate.live(w.getPlanExpiresAt(), now) ? w.getPlanExpiresAt() : now;
            end = start.atZone(ZoneOffset.UTC).plusMonths(1).toInstant();
            w.setPlan(p.getBand(), end);
        }
        p.paid(paymentId, start, end, now);
        payments.saveAndFlush(p);
        w.setUpdatedAt(now);
        workflows.save(w);
        audit.recordOrg(p.getOrgId(), actor, null, "WORKFLOW_PLAN_PAID", "workflow", w.getId().toString(), "SUCCESS",
                p.getPurpose() + " " + p.getBand() + " until " + end + " via " + via);
        metrics.counter("exiwave.connect.trust.payments", "outcome", "paid", "via", via, "purpose", p.getPurpose()).increment();
        notify(w, "workflow-paid");
        return true;
    }

    @Transactional
    public int remind(int batch) {
        Instant now = clock.instant();
        int n = 0;
        for (Workflow w : workflows.planReminderDue(now, now.minus(gate.grace()), now.plus(Duration.ofDays(3)), PageRequest.of(0, batch))) {
            boolean ended = !w.getPlanExpiresAt().isAfter(now);
            w.setPlanNotifiedAt(now);
            workflows.save(w);
            notify(w, ended ? "workflow-grace" : "workflow-ending");
            n++;
        }
        return n;
    }

    private void notify(Workflow w, String event) {
        BusinessAccount b = w.getBusinessAccountId() == null ? null : accounts.findById(w.getBusinessAccountId()).orElse(null);
        if (b == null) b = accounts.findByOrgId(w.getOrgId()).stream().findFirst().orElse(null);
        if (b != null) verification.notifyOwners(b, event);
    }

    private Workflow load(OrgContext ctx, UUID id) {
        return workflows.findByIdAndOrgId(id, ctx.orgId()).orElseThrow(() -> ApiException.notFound("Workflow"));
    }

    private static String trim(String s, int n) { return s == null ? "" : s.length() > n ? s.substring(0, n) : s; }
}
