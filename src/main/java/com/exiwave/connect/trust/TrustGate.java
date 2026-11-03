package com.exiwave.connect.trust;

import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import com.exiwave.connect.domain.BusinessAccount;
import com.exiwave.connect.domain.ConnectRepositories;
import com.exiwave.connect.domain.Workflow;
import com.exiwave.connect.workflow.NodeType;
import com.exiwave.connect.workflow.WorkflowDefinition;
import org.springframework.stereotype.Component;

import java.text.NumberFormat;
import java.time.Clock;
import java.time.Instant;
import java.util.*;

/**
 * The one place that decides whether a business may publish workflows and answer customers:
 * an active <b>category tick</b> (reviewed verification) and an active <b>paid plan</b>.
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
    private final TrustProperties props;
    private final Clock clock;

    public TrustGate(ConnectRepositories.BusinessAccounts accounts, TrustProperties props, Clock clock) {
        this.accounts = accounts;
        this.props = props;
        this.clock = clock;
    }

    public boolean enforced() { return props.enforced(); }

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
        if (!b.planActive(now)) out.add(b.getPlanExpiresAt() == null
                ? "Activate a plan for @" + b.getHandle() + " (" + price(props.monthlyPaise()) + "/month or " + price(props.yearlyPaise()) + "/year)."
                : "@" + b.getHandle() + "'s plan has ended. Renew it on the Business page.");
        return out;
    }

    public boolean canAnswer(BusinessAccount b) { return blockers(b, clock.instant()).isEmpty(); }

    /** Publish / enable / roll back: throws with the reasons when the workflow's business isn't ready. */
    public void requirePublishable(UUID orgId, WorkflowDefinition def) {
        if (!props.enforced()) return;
        List<String> why = publishBlockers(orgId, def);
        if (!why.isEmpty()) throw new ApiException(ErrorCode.BUSINESS_RULE_VIOLATION, String.join(" ", why));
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
        if (!why.isEmpty()) throw new ApiException(ErrorCode.BUSINESS_RULE_VIOLATION, "This workflow is paused: " + String.join(" ", why));
    }

    public static String price(long paise) {
        NumberFormat f = NumberFormat.getNumberInstance(new Locale("en", "IN"));
        f.setMaximumFractionDigits(paise % 100 == 0 ? 0 : 2);
        f.setMinimumFractionDigits(paise % 100 == 0 ? 0 : 2);
        return "₹" + f.format(paise / 100.0);
    }
}
