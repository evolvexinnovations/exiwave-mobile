package com.exiwave.connect.trust;

import com.exiwave.common.audit.AuditService;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.connect.access.ConnectAccess;
import com.exiwave.connect.access.OrgContext;
import com.exiwave.connect.access.Permission;
import com.exiwave.connect.domain.BusinessAccount;
import com.exiwave.connect.domain.ConnectRepositories;
import com.exiwave.connect.trust.TrustDtos.*;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.micrometer.core.instrument.MeterRegistry;
import org.springframework.data.domain.PageRequest;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.*;

/**
 * Paid plans for business accounts (monthly / yearly, Razorpay). Owners pay only <b>after</b> their category tick was
 * approved. The amount always comes from the server's price list; a payment counts once — either when the checkout
 * signature checks out or when Razorpay's signed webhook confirms it, whichever arrives first. Paying again extends the
 * current period instead of overlapping it.
 */
@Service
public class PlanService {
    private final ConnectRepositories.BusinessAccounts accounts;
    private final TrustRepositories.Payments payments;
    private final BusinessVerificationService verification;
    private final RazorpayGateway razorpay;
    private final TrustGate gate;
    private final ConnectAccess access;
    private final AuditService audit;
    private final RateLimiter rateLimiter;
    private final MeterRegistry metrics;
    private final TrustProperties props;
    private final ObjectMapper json;
    private final Clock clock;
    private final com.exiwave.connect.pricing.PricingService pricing;
    private final WorkflowPlanService workflowPlans;

    public PlanService(ConnectRepositories.BusinessAccounts accounts, TrustRepositories.Payments payments, BusinessVerificationService verification,
                       RazorpayGateway razorpay, TrustGate gate, ConnectAccess access, AuditService audit, RateLimiter rateLimiter,
                       MeterRegistry metrics, TrustProperties props, ObjectMapper json, Clock clock,
                       com.exiwave.connect.pricing.PricingService pricing, WorkflowPlanService workflowPlans) {
        this.accounts = accounts; this.payments = payments; this.verification = verification; this.razorpay = razorpay; this.gate = gate;
        this.access = access; this.audit = audit; this.rateLimiter = rateLimiter; this.metrics = metrics; this.props = props; this.json = json; this.clock = clock;
        this.pricing = pricing; this.workflowPlans = workflowPlans;
    }

    public List<PriceView> prices() {
        long m = pricing.tickMonthly(), y = pricing.tickYearly();
        return List.of(new PriceView("MONTHLY", m, props.currency(), TrustGate.price(m) + " / month"),
                new PriceView("YEARLY", y, props.currency(), TrustGate.price(y) + " / year"));
    }

    long amountFor(String interval) { return "YEARLY".equals(interval) ? pricing.tickYearly() : pricing.tickMonthly(); }

    // ---------------------------------------------------------------- overview

    @Transactional(readOnly = true)
    public TrustOverview overview(AuthenticatedUser me, UUID orgId, UUID businessId) {
        OrgContext ctx = access.require(me, orgId, Permission.ORG_VIEW);
        BusinessAccount b = business(ctx, businessId);
        Instant now = clock.instant();
        boolean manage = ctx.permissions().contains(Permission.ORG_MANAGE);
        String cannot = manage ? verification.cannotRequestReason(b, now) : "Only organization owners and admins can request verification.";
        List<String> blockers = gate.blockers(b, now);
        return new TrustOverview(b.getId(), b.getHandle(), b.getDisplayName(), verification.tick(b, now),
                new PlanView(gate.subscriptionLive(b, now), b.getPlanInterval(), b.getPlanExpiresAt(), gate.enforced(), gate.inGrace(b.getPlanExpiresAt(), now),
                        b.getPlanExpiresAt() == null ? null : b.getPlanExpiresAt().plus(gate.grace())),
                manage ? verification.latest(b.getId()) : null, manage && cannot == null, cannot, manage ? verification.provenEmailDomain(b, now) : null,
                blockers.isEmpty(), blockers, prices(), razorpay.configured(), razorpay.configured() ? razorpay.keyId() : null,
                manage ? payments.findByBusinessAccountIdOrderByCreatedAtDesc(b.getId()).stream().filter(x -> "TICK".equals(x.getPurpose())).limit(24).map(PlanService::view).toList() : List.of());
    }

    // ---------------------------------------------------------------- checkout

    @Transactional
    public OrderView createOrder(AuthenticatedUser me, UUID orgId, UUID businessId, CreateOrder req) {
        rateLimiter.check("plan:order:" + me.userId(), 20, Duration.ofHours(1));
        OrgContext ctx = access.require(me, orgId, Permission.ORG_MANAGE);
        BusinessAccount b = business(ctx, businessId);
        Instant now = clock.instant();
        if (!b.tickActive(now)) throw ApiException.invalidState("The verification subscription can be bought once @" + b.getHandle() + "'s verification is approved by ExiWave.");
        if (b.getPlanExpiresAt() != null && b.getPlanExpiresAt().isAfter(now.plus(Duration.ofDays(400))))
            throw ApiException.invalidState("This plan is already paid well ahead. You can renew closer to the end date.");
        long amount = amountFor(req.interval());
        RazorpayGateway.Order order = razorpay.createOrder(amount, props.currency(), "biz-" + b.getId().toString().substring(0, 8) + "-" + now.getEpochSecond(),
                Map.of("businessAccountId", b.getId().toString(), "orgId", ctx.orgId().toString(), "interval", req.interval()));
        TrustRecords.Payment p = payments.save(new TrustRecords.Payment(ctx.orgId(), b.getId(), req.interval(), amount, props.currency(), "RAZORPAY", order.id(), me.userId(), null, now));
        audit.recordOrg(ctx.orgId(), me.userId(), me.deviceId(), "BUSINESS_PLAN_ORDER_CREATED", "business_account", b.getId().toString(), "SUCCESS", req.interval() + " " + amount);
        return new OrderView(p.getId(), order.id(), amount, props.currency(), razorpay.keyId(), b.getDisplayName(),
                "ExiWave verification (" + ("YEARLY".equals(req.interval()) ? "yearly" : "monthly") + ") for @" + b.getHandle());
    }

    /** The checkout handler's result. Valid signature → the plan is extended (once). */
    @Transactional
    public TrustOverview confirm(AuthenticatedUser me, UUID orgId, UUID businessId, ConfirmPayment req) {
        OrgContext ctx = access.require(me, orgId, Permission.ORG_MANAGE);
        BusinessAccount b = business(ctx, businessId);
        TrustRecords.Payment p = payments.findByProviderOrderId(req.orderId()).filter(x -> x.getBusinessAccountId().equals(b.getId()))
                .orElseThrow(() -> ApiException.notFound("Payment"));
        if (!razorpay.paymentSignatureValid(req.orderId(), req.paymentId(), req.signature())) {
            audit.recordOrg(ctx.orgId(), me.userId(), me.deviceId(), "BUSINESS_PLAN_PAYMENT_REJECTED", "business_account", b.getId().toString(), "DENIED", "bad signature");
            metrics.counter("exiwave.connect.trust.payments", "outcome", "bad_signature").increment();
            throw ApiException.badRequest("We couldn't confirm this payment. If money was taken, it will be confirmed automatically within a few minutes.");
        }
        markPaid(p, req.paymentId(), me.userId(), "checkout");
        return overview(me, orgId, businessId);
    }

    /**
     * Razorpay webhook (payment.captured / order.paid). Signed with the webhook secret; unknown orders and repeated
     * deliveries are acknowledged without effect. Returns what happened, for the log.
     */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private org.springframework.beans.factory.ObjectProvider<com.exiwave.channels.ChannelPlanService> channelPlans;

    @Transactional
    public String webhook(String rawBody, String signature) {
        if (!razorpay.webhookSignatureValid(rawBody, signature)) {
            metrics.counter("exiwave.connect.trust.webhook", "outcome", "bad_signature").increment();
            throw new ApiException(com.exiwave.common.error.ErrorCode.UNAUTHENTICATED, "Invalid signature.");
        }
        try {
            JsonNode n = json.readTree(rawBody);
            String event = n.path("event").asText();
            if (!"payment.captured".equals(event) && !"order.paid".equals(event)) return "ignored";
            JsonNode pay = n.path("payload").path("payment").path("entity");
            String orderId = pay.path("order_id").asText(n.path("payload").path("order").path("entity").path("id").asText());
            String paymentId = pay.path("id").asText();
            long amount = pay.path("amount").asLong(-1);
            Optional<TrustRecords.Payment> p = payments.findByProviderOrderId(orderId);
            if (paymentId.isBlank()) return "unknown";
            if (p.isEmpty()) {
                // 23 Dec: channel verification plans share the Razorpay account and this webhook.
                com.exiwave.channels.ChannelPlanService cp = channelPlans == null ? null : channelPlans.getIfAvailable();
                String r = cp == null ? null : cp.onWebhookPaid(orderId, paymentId, amount, pay.path("currency").asText());
                return r == null ? "unknown" : r;
            }
            if (amount != p.get().getAmountPaise() || !p.get().getCurrency().equals(pay.path("currency").asText())) {
                audit.recordOrg(p.get().getOrgId(), null, null, "BUSINESS_PLAN_PAYMENT_MISMATCH", "business_account", p.get().getBusinessAccountId().toString(), "DENIED", "amount " + amount);
                return "mismatch";
            }
            return markPaid(p.get(), paymentId, null, "webhook") ? "paid" : "duplicate";
        } catch (java.io.IOException e) {
            return "unreadable";
        }
    }

    /** Super administrators can give a plan without payment (pilots, public bodies); always audited. */
    @Transactional
    public PaymentView complimentary(AuthenticatedUser me, UUID businessId, Complimentary req) {
        access.requireSuperAdmin(me);
        BusinessAccount b = accounts.findById(businessId).orElseThrow(() -> ApiException.notFound("Business account"));
        Instant now = clock.instant();
        TrustRecords.Payment p = payments.save(new TrustRecords.Payment(b.getOrgId(), b.getId(), req.interval(), 0, props.currency(), "COMPLIMENTARY", null, me.userId(), req.reason().trim(), now));
        markPaid(p, null, me.userId(), "complimentary");
        return view(p);
    }

    /** Idempotent: a payment that is already PAID does nothing. Workflow months are applied by {@link WorkflowPlanService}. */
    private boolean markPaid(TrustRecords.Payment p, String paymentId, UUID actor, String via) {
        if ("PAID".equals(p.getStatus())) return false;
        if (!"TICK".equals(p.getPurpose())) return workflowPlans.applyPaid(p, paymentId, actor, via);
        BusinessAccount b = accounts.findById(p.getBusinessAccountId()).orElseThrow();
        Instant now = clock.instant();
        // Renewing early or during the grace period continues from the old end date (grace days aren't free months).
        Instant start = gate.live(b.getPlanExpiresAt(), now) ? b.getPlanExpiresAt() : now;
        Instant end = "YEARLY".equals(p.getPlanInterval()) ? start.atZone(ZoneOffset.UTC).plusYears(1).toInstant() : start.atZone(ZoneOffset.UTC).plusMonths(1).toInstant();
        p.paid(paymentId, start, end, now);
        payments.saveAndFlush(p);
        b.setPlan(p.getPlanInterval(), end).setUpdatedAt(now);
        accounts.save(b);
        audit.recordOrg(p.getOrgId(), actor, null, "BUSINESS_PLAN_PAID", "business_account", b.getId().toString(), "SUCCESS",
                p.getPlanInterval() + " until " + end + " via " + via);
        metrics.counter("exiwave.connect.trust.payments", "outcome", "paid", "via", via).increment();
        verification.notifyOwners(b, "plan-paid");
        return true;
    }

    /** Owners hear 3 days before a subscription or workflow month ends, and once more during the grace period. */
    @Scheduled(fixedDelayString = "PT6H", initialDelayString = "PT9M")
    public void reminders() {
        try { remind(200); } catch (RuntimeException e) { org.slf4j.LoggerFactory.getLogger(getClass()).warn("plan reminder sweep failed: {}", e.getClass().getSimpleName()); }
    }

    @Transactional
    public int remind(int batch) {
        Instant now = clock.instant();
        int n = 0;
        for (BusinessAccount b : accounts.planReminderDue(now, now.minus(gate.grace()), now.plus(Duration.ofDays(3)), PageRequest.of(0, batch))) {
            boolean ended = !b.getPlanExpiresAt().isAfter(now);
            b.setPlanNotifiedAt(now);
            accounts.save(b);
            verification.notifyOwners(b, ended ? "plan-grace" : "plan-ending");
            n++;
        }
        return n + workflowPlans.remind(batch);
    }

    private BusinessAccount business(OrgContext ctx, UUID id) {
        return accounts.findByIdAndOrgId(id, ctx.orgId()).orElseThrow(() -> ApiException.notFound("Business account"));
    }

    static PaymentView view(TrustRecords.Payment p) {
        return new PaymentView(p.getId(), p.getPlanInterval(), p.getAmountPaise(), p.getCurrency(), p.getProvider(), p.getStatus(),
                p.getPeriodStart(), p.getPeriodEnd(), p.getCreatedAt(), p.getPaidAt(), p.getNote(), p.getPurpose(), p.getWorkflowId(), p.getBand());
    }
}
