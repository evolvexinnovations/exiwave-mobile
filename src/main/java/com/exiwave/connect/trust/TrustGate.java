package com.exiwave.connect.trust;

import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import com.exiwave.connect.domain.BusinessAccount;
import com.exiwave.connect.domain.ConnectRepositories;
import com.exiwave.connect.domain.Workflow;
import com.exiwave.connect.workflow.NodeType;
import com.exiwave.connect.workflow.WorkflowDefinition;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.Instant;
import java.util.*;

/**
 * The one place that decides whether a business may publish workflows and answer customers (pricing v2):
 * <ol>
 *   <li>an active <b>category tick</b> (reviewed verification) <b>and</b> its paid verification subscription
 *       (₹499/month or yearly) — without the subscription the tick isn't shown;</li>
 *   <li>for each workflow, its own paid month for a size band at least as big as the version going live
 *       ({@link com.exiwave.connect.pricing.PricingService}).</li>
 * </ol>
 * Both keep working for {@code grace-days} after a period ends; then the tick disappears and the workflow stops answering.
 * <ul>
 *   <li>Chat workflows are bound to a business account: that account must pass.</li>
 *   <li>Other workflows (forms, API, webhooks, schedules) belong to the organization: at least one of its business
 *       accounts must pass.</li>
 * </ul>
 * When {@code exiwave.connect.trust.enforce=false} (tests of unrelated features only) everything passes.
 */
@Component
public class TrustGate {
    private final ConnectRepositories.BusinessAccounts accounts;
    private final com.exiwave.connect.pricing.PricingService pricing;
    private final TrustProperties props;
    private final Clock clock;

    public TrustGate(ConnectRepositories.BusinessAccounts accounts, com.exiwave.connect.pricing.PricingService pricing, TrustProperties props, Clock clock) {
        this.accounts = accounts;
        this.pricing = pricing;
        this.props = props;
        this.clock = clock;
    }

    public boolean enforced() { return props.enforced(); }

    public java.time.Duration grace() { return java.time.Duration.ofDays(props.graceDays()); }

    /** Paid until {@code expiresAt}, plus the grace period. */
    public boolean live(Instant expiresAt, Instant now) { return expiresAt != null && expiresAt.plus(grace()).isAfter(now); }

    /** Ended but still inside the grace period. */
    public boolean inGrace(Instant expiresAt, Instant now) { return expiresAt != null && !expiresAt.isAfter(now) && live(expiresAt, now); }

    public boolean subscriptionLive(BusinessAccount b, Instant now) { return live(b.getPlanExpiresAt(), now); }

    /** What customers see: the tick needs both the approval and a live verification subscription. */
    public boolean tickShown(BusinessAccount b) {
        Instant now = clock.instant();
        if (!props.enforced()) return b.isVerified();
        return b.isVerified() && b.tickActive(now) && subscriptionLive(b, now);
    }

    /** What still stands between this business and publishing (empty = nothing). */
    public List<String> blockers(BusinessAccount b, Instant now) {
        if (!props.enforced()) return List.of();
        List<String> out = new ArrayList<>();
        if (!b.tickActive(now)) out.add(switch (b.getTickStatus()) {
            case "PENDING" -> "@" + b.getHandle() + "'s verification is being reviewed by ExiWave.";
            case "SUSPENDED", "REVOKED" -> "@" + b.getHandle() + "'s verification is on hold. Contact ExiWave support.";
            case "VERIFIED", "EXPIRED" -> "@" + b.getHandle() + "'s verification has expired. Renew it on the Business page.";
            default -> "Get @" + b.getHandle() + " verified first (Business → Get verified).";
        });
        if (!subscriptionLive(b, now)) out.add(b.getPlanExpiresAt() == null
                ? "Activate the verification subscription for @" + b.getHandle() + " (" + price(pricing.tickMonthly()) + "/month or " + price(pricing.tickYearly()) + "/year)."
                : "@" + b.getHandle() + "'s verification subscription has ended, so its tick is hidden. Renew it on the Business page.");
        return out;
    }

    /** This workflow's own month: paid, not past grace, and for a band at least as big as {@code def} needs. */
    public List<String> workflowBlockers(Workflow w, WorkflowDefinition def) {
        if (!props.enforced() || w == null) return List.of();
        Instant now = clock.instant();
        com.exiwave.connect.pricing.PricingService.Size size = pricing.size(def);
        var need = size.band();
        String what = need.label() + " (" + size.units() + " units)";
        if (w.getPlanExpiresAt() == null) return List.of("Pay for this workflow to go live: " + what + " — " + need.price() + ".");
        if (!live(w.getPlanExpiresAt(), now)) return List.of("This workflow's month has ended. Renew it to go live again: " + what + " — " + need.price() + ".");
        var paid = pricing.band(w.getPlanBand()).orElse(null);
        if (paid == null || paid.level() < need.level())
            return List.of("This version is a " + what + "; you've paid for " + (paid == null ? "a smaller band" : paid.label()) + ". Pay the difference ("
                    + price(Math.max(0, need.amountPaise() - (paid == null ? 0 : paid.amountPaise()))) + ") to go live with it.");
        return List.of();
    }

    public boolean workflowLive(Workflow w) { return !props.enforced() || live(w.getPlanExpiresAt(), clock.instant()); }

    public boolean canAnswer(BusinessAccount b) { return blockers(b, clock.instant()).isEmpty(); }

    /** Publish / enable / roll back: throws with the reasons when the business or this workflow's month isn't ready. */
    public void requirePublishable(Workflow w, WorkflowDefinition def) {
        if (!props.enforced()) return;
        List<String> why = publishBlockers(w, def);
        if (!why.isEmpty()) throw new ApiException(ErrorCode.BUSINESS_RULE_VIOLATION, String.join(" ", why));
    }

    public List<String> publishBlockers(Workflow w, WorkflowDefinition def) {
        if (!props.enforced()) return List.of();
        List<String> out = new ArrayList<>(publishBlockers(w.getOrgId(), def));
        out.addAll(workflowBlockers(w, def));
        return out;
    }

    public List<String> publishBlockers(UUID orgId, WorkflowDefinition def) {
        if (!props.enforced()) return List.of();
        Instant now = clock.instant();
        WorkflowDefinition.Node t = def == null ? null : def.trigger();
        boolean chat = t != null && NodeType.parse(t.type()).map(NodeType::isConversationTrigger).orElse(false);
        if (chat && t.cfg().get("businessAccountId") != null) {
            try {
                UUID id = UUID.fromString(String.valueOf(t.cfg().get("businessAccountId")));
                return accounts.findByIdAndOrgId(id, orgId).map(b -> blockers(b, now)).orElse(List.of("Choose the business account for this chat workflow."));
            } catch (IllegalArgumentException e) { return List.of("Choose the business account for this chat workflow."); }
        }
        return orgBlockers(orgId, now);
    }

    /** Non-chat workflows: some business account of the organization must be verified and on a plan. */
    public List<String> orgBlockers(UUID orgId, Instant now) {
        if (!props.enforced()) return List.of();
        List<BusinessAccount> all = accounts.findByOrgId(orgId);
        if (all.isEmpty()) return List.of("Create a business account and get it verified first (Business page).");
        for (BusinessAccount b : all) if (blockers(b, now).isEmpty()) return List.of();
        return blockers(all.get(0), now);
    }

    /** Runs started by forms, API calls, webhooks and schedules stop when no business of the organization qualifies any more. */
    public void requireRunnable(Workflow w) {
        if (!props.enforced()) return;
        List<String> why = w.getBusinessAccountId() != null
                ? accounts.findById(w.getBusinessAccountId()).map(b -> blockers(b, clock.instant())).orElse(List.of("The business account no longer exists."))
                : orgBlockers(w.getOrgId(), clock.instant());
        if (why.isEmpty() && !workflowLive(w)) why = List.of("its paid month has ended — renew it in the console.");
        if (!why.isEmpty()) throw new ApiException(ErrorCode.BUSINESS_RULE_VIOLATION, "This workflow is paused: " + String.join(" ", why));
    }

    public static String price(long paise) { return com.exiwave.connect.pricing.PricingService.rupees(paise); }
}
