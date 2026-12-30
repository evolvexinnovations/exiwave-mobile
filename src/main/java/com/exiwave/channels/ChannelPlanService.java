package com.exiwave.channels;

import com.exiwave.common.audit.AuditService;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.events.DomainEvents;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.connect.trust.RazorpayGateway;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

/**
 * Paid channel verification (23 Dec, owner mockup screens 5–6): "Get Verified" — Monthly ₹499 or Yearly ₹4,999.
 *
 * <ul>
 *   <li><b>Eligibility</b> (checked again when paying): at least 1,000 followers; a complete profile (name,
 *       description, logo, banner); no take-down in the last 90 days.</li>
 *   <li><b>Pay</b>: a Razorpay order (the key secret never leaves the server); the payment counts only when
 *       Razorpay's signature checks out (checkout handler, or the signed webhook if the app was closed).</li>
 *   <li><b>Review</b>: a paid payment files a <i>priority</i> request in the existing reviewer queue. Approval
 *       verifies the channel until the plan's end; rejection marks the payment REFUND_DUE for an admin to refund.</li>
 *   <li><b>Renewal</b>: paying while verified on a plan extends the end date at once (no new review).</li>
 *   <li><b>Expiry</b>: a daily job removes badges whose plan ended, and tells the owner.</li>
 * </ul>
 */
@Service
public class ChannelPlanService {
    private static final Logger log = LoggerFactory.getLogger(ChannelPlanService.class);
    public static final long MONTHLY_PAISE = 49_900L;   // ₹499 / month
    public static final long YEARLY_PAISE = 499_900L;   // ₹4,999 / year
    /** The long-term rule; 30 Dec (owner, testing) the live minimum is exiwave.channel-verification.min-followers (2). */
    public static final int MIN_FOLLOWERS = 1_000;
    public static final Duration VIOLATION_WINDOW = Duration.ofDays(90);
    static final String CURRENCY = "INR";

    private final ChannelRepositories.Channels channels;
    private final ChannelRepositories.Admins admins;
    private final ChannelRepositories.Follows follows;
    private final ChannelRepositories.VerificationRequests requests;
    private final ChannelRepositories.VerificationPayments payments;
    private final RazorpayGateway razorpay;
    private final RateLimiter rateLimiter;
    private final AuditService audit;
    private final ApplicationEventPublisher events;
    private final Clock clock;
    /** 29 Dec (owner): off for now — followers and a complete profile are shown but don't block applying. */
    private final boolean requireEligibility;
    /** 30 Dec (owner: "remove constraint and set to minimum 2 for now for testing"): followers needed, and whether a complete profile is. */
    private final int minFollowers;
    private final boolean requireProfile;

    public ChannelPlanService(ChannelRepositories.Channels channels, ChannelRepositories.Admins admins, ChannelRepositories.Follows follows,
                              ChannelRepositories.VerificationRequests requests, ChannelRepositories.VerificationPayments payments,
                              RazorpayGateway razorpay, RateLimiter rateLimiter, AuditService audit, ApplicationEventPublisher events, Clock clock,
                              @org.springframework.beans.factory.annotation.Value("${exiwave.channel-verification.require-eligibility:true}") boolean requireEligibility,
                              @org.springframework.beans.factory.annotation.Value("${exiwave.channel-verification.min-followers:2}") int minFollowers,
                              @org.springframework.beans.factory.annotation.Value("${exiwave.channel-verification.require-profile:false}") boolean requireProfile) {
        this.channels = channels; this.admins = admins; this.follows = follows; this.requests = requests; this.payments = payments;
        this.razorpay = razorpay; this.rateLimiter = rateLimiter; this.audit = audit; this.events = events; this.clock = clock;
        this.requireEligibility = requireEligibility;
        this.minFollowers = Math.max(0, minFollowers);
        this.requireProfile = requireProfile;
    }

    public record PlanView(String id, long amountPaise, String currency, String period, Integer savePercent) {}
    /** {@code required}: whether followers / profile block applying right now (false while the owner has it switched off). */
    public record Eligibility(long followers, int minFollowers, boolean hasName, boolean hasDescription, boolean hasLogo, boolean hasBanner,
                              boolean noRecentViolations, boolean eligible, boolean required, boolean profileRequired) {}
    public record PendingView(UUID requestId, String plan, String status, Instant paidAt, String reviewNote) {}
    public record Overview(UUID channelId, String channelName, boolean verified, String plan, Instant verifiedUntil, List<PlanView> plans,
                           Eligibility eligibility, PendingView latest, boolean paymentsEnabled, boolean isOwner, boolean canRenew) {}
    public record OrderView(UUID paymentId, String orderId, long amountPaise, String currency, String keyId, String channelName, String plan) {}
    public record Confirm(String orderId, String paymentId, String signature) {}

    public static Duration period(String plan) { return "YEARLY".equals(plan) ? Duration.ofDays(365) : Duration.ofDays(30); }
    static long price(String plan) { return "YEARLY".equals(plan) ? YEARLY_PAISE : MONTHLY_PAISE; }

    public static List<PlanView> plans() {
        int save = (int) Math.round(100.0 * (1 - (double) YEARLY_PAISE / (MONTHLY_PAISE * 12))); // 17
        return List.of(new PlanView("MONTHLY", MONTHLY_PAISE, CURRENCY, "month", null), new PlanView("YEARLY", YEARLY_PAISE, CURRENCY, "year", save));
    }

    @Transactional(readOnly = true)
    public Overview overview(AuthenticatedUser me, UUID channelId) {
        Channel c = channel(channelId);
        String role = role(c.getId(), me.userId());
        if (role == null) throw ApiException.forbidden("Only channel admins can see this.");
        PendingView latest = requests.findFirstByChannelIdOrderByCreatedAtDesc(c.getId())
                .map(r -> new PendingView(r.getId(), r.getPlan(), r.getStatus(),
                        r.getPaymentId() == null ? null : payments.findById(r.getPaymentId()).map(ChannelVerificationPayment::getPaidAt).orElse(null), r.getReviewNote()))
                .orElse(null);
        return new Overview(c.getId(), c.getName(), c.isVerified(), c.getVerifiedPlan(), c.getVerifiedUntil(), plans(), eligibility(c),
                latest, razorpay.configured(), "OWNER".equals(role), c.isVerified() && c.getVerifiedUntil() != null);
    }

    /** Owner only, eligible, not already waiting for review: a Razorpay order for the chosen plan. */
    @Transactional
    public OrderView order(AuthenticatedUser me, UUID channelId, String plan) {
        Channel c = channel(channelId);
        requireOwner(c, me.userId());
        String p = plan == null ? "" : plan.trim().toUpperCase();
        if (!p.equals("MONTHLY") && !p.equals("YEARLY")) throw ApiException.badRequest("Choose Monthly or Yearly.");
        rateLimiter.check("channel:plan:order:" + me.userId(), 10, Duration.ofHours(1));
        boolean renewal = c.isVerified() && c.getVerifiedUntil() != null;
        if (c.isVerified() && !renewal) throw ApiException.invalidState("This channel is already verified.");
        if (!renewal) {
            Eligibility e = eligibility(c);
            if (!e.eligible()) throw ApiException.invalidState(reason(e));
            if (requests.findFirstByChannelIdAndStatus(c.getId(), "PENDING").isPresent())
                throw ApiException.invalidState("A verification request is already waiting for review.");
        }
        Instant now = clock.instant();
        long amount = price(p);
        RazorpayGateway.Order o = razorpay.createOrder(amount, CURRENCY, "chv-" + c.getId().toString().substring(0, 8) + "-" + now.getEpochSecond(),
                Map.of("kind", "channel_verification", "channelId", c.getId().toString(), "plan", p));
        ChannelVerificationPayment pay = payments.save(new ChannelVerificationPayment(c.getId(), me.userId(), p, amount, CURRENCY, "RAZORPAY", o.id(), now));
        audit.success(me.userId(), me.deviceId(), "CHANNEL_PLAN_ORDER", "channel", c.getId().toString());
        return new OrderView(pay.getId(), o.id(), amount, CURRENCY, razorpay.keyId(), c.getName(), p);
    }

    /** The checkout handler's result: valid signature → paid → priority request (or renewal). */
    @Transactional
    public Overview confirm(AuthenticatedUser me, UUID channelId, Confirm req) {
        Channel c = channel(channelId);
        requireOwner(c, me.userId());
        ChannelVerificationPayment p = payments.findByProviderOrderId(req.orderId()).filter(x -> x.getChannelId().equals(c.getId()))
                .orElseThrow(() -> ApiException.notFound("Payment"));
        if (!razorpay.paymentSignatureValid(req.orderId(), req.paymentId(), req.signature())) {
            audit.record(me.userId(), me.deviceId(), "CHANNEL_PLAN_SIGNATURE_INVALID", "channel", c.getId().toString(), "FAILURE", req.orderId());
            throw ApiException.forbidden("The payment couldn't be confirmed.");
        }
        paid(p, req.paymentId());
        return overview(me, channelId);
    }

    /** Razorpay webhook for an order that is a channel plan (PlanService hands over orders it doesn't know). Null = not ours. */
    @Transactional
    public String onWebhookPaid(String orderId, String paymentId, long amountPaise, String currency) {
        Optional<ChannelVerificationPayment> p = payments.findByProviderOrderId(orderId);
        if (p.isEmpty()) return null;
        if (amountPaise != p.get().getAmountPaise() || !p.get().getCurrency().equals(currency)) {
            audit.record(p.get().getUserId(), null, "CHANNEL_PLAN_PAYMENT_MISMATCH", "channel", p.get().getChannelId().toString(), "DENIED", "amount " + amountPaise);
            return "mismatch";
        }
        boolean fresh = p.get().isAwaiting();
        paid(p.get(), paymentId);
        return fresh ? "paid" : "duplicate";
    }

    /** Idempotent: a second confirmation (checkout + webhook) changes nothing. */
    private void paid(ChannelVerificationPayment p, String paymentId) {
        if (!p.isAwaiting()) return;
        Instant now = clock.instant();
        p.paid(paymentId, now);
        Channel c = channel(p.getChannelId());
        if (c.isVerified() && c.getVerifiedUntil() != null) {
            Instant from = c.getVerifiedUntil().isAfter(now) ? c.getVerifiedUntil() : now;
            c.extendVerification(p.getPlan(), from.plus(period(p.getPlan())), now);
            channels.save(c);
            p.used(null);
            audit.success(p.getUserId(), null, "CHANNEL_PLAN_RENEWED", "channel", c.getId().toString());
        } else {
            ChannelVerificationRequest r = new ChannelVerificationRequest(c.getId(), p.getUserId(), c.getName(), "OTHER", null, null,
                    "Paid plan: " + p.getPlan(), now);
            r.paidWith(p.getPlan(), p.getId());
            r = requests.save(r);
            p.used(r.getId());
            audit.success(p.getUserId(), null, "CHANNEL_PLAN_PAID", "channel", c.getId().toString());
        }
        payments.save(p);
    }

    /** Daily: badges whose paid plan ended are removed, and the owner is told (they can renew). */
    @Scheduled(cron = "0 15 3 * * *", zone = "Asia/Kolkata")
    @Transactional
    public int expire() {
        Instant now = clock.instant();
        int n = 0;
        for (Channel c : channels.findVerifiedUntilBefore(now)) {
            c.unverify(now);
            channels.save(c);
            events.publishEvent(new DomainEvents.PushRequested(c.getOwnerId(), null, "channel.verification", "cverx:" + c.getId() + ":" + now.toEpochMilli(),
                    Map.of("channelId", c.getId().toString(), "channelName", c.getName(), "status", "EXPIRED"), false, false));
            n++;
        }
        if (n > 0) log.info("channel verification: {} paid badge(s) expired", n);
        return n;
    }

    Eligibility eligibility(Channel c) {
        long f = follows.countByChannelId(c.getId());
        boolean name = c.getName() != null && !c.getName().isBlank();
        boolean desc = c.getDescription() != null && !c.getDescription().isBlank();
        boolean logo = c.getAvatarUpdatedAt() != null;
        boolean banner = c.getBannerUpdatedAt() != null;
        boolean clean = !c.isTakenDown() && (c.getTakenDownAt() == null || c.getTakenDownAt().isBefore(clock.instant().minus(VIOLATION_WINDOW)));
        boolean allMet = f >= minFollowers && (!requireProfile || (name && desc && logo && banner));
        // 29 Dec (owner, temporary): with the requirements off, any owner whose channel has no recent violation may apply.
        return new Eligibility(f, minFollowers, name, desc, logo, banner, clean, clean && (!requireEligibility || allMet), requireEligibility, requireEligibility && requireProfile);
    }

    static String reason(Eligibility e) {
        if (!e.noRecentViolations()) return "Channels with a policy violation in the last 90 days can't apply yet.";
        if (e.followers() < e.minFollowers()) return "A channel needs at least " + e.minFollowers() + " followers to apply (it has " + e.followers() + ").";
        if (e.profileRequired() && !e.hasDescription()) return "Add a description to the channel first.";
        if (e.profileRequired() && !e.hasLogo()) return "Add a channel photo (logo) first.";
        if (e.profileRequired() && !e.hasBanner()) return "Add a channel banner first.";
        if (!e.noRecentViolations()) return "Channels with a policy violation in the last 90 days can't apply yet.";
        return "This channel can't apply yet.";
    }

    private Channel channel(UUID id) {
        Channel c = channels.findById(id).orElseThrow(() -> ApiException.notFound("Channel"));
        if (c.isDeleted()) throw ApiException.notFound("Channel");
        return c;
    }

    private String role(UUID channelId, UUID userId) {
        return admins.findById(new ChannelEntities.MemberKey(channelId, userId)).map(a -> a.role).orElse(null);
    }

    private void requireOwner(Channel c, UUID userId) {
        if (!"OWNER".equals(role(c.getId(), userId))) throw ApiException.forbidden("Only the channel's owner can do that.");
    }
}
