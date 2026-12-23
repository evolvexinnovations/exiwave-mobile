package com.exiwave.channels;

import com.exiwave.circles.verification.CommunityVerificationService;
import com.exiwave.circles.verification.VerificationPolicy;
import com.exiwave.common.api.PageResponse;
import com.exiwave.common.audit.AuditService;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.events.DomainEvents;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.identity.UserService;
import com.exiwave.identity.dto.UserDtos;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.*;

/**
 * 3 Dec (owner): what channel admins and platform reviewers need on top of {@link ChannelService}.
 * <ul>
 *   <li><b>Followers:</b> a channel's owner and admins see who follows — name, photo and when; never phone numbers.
 *       Followers are told in the app that admins can see this.</li>
 *   <li><b>Verification:</b> the owner asks for the verified badge (organisation, category, website / official
 *       e-mail, note); a platform verification reviewer approves or rejects with a note. Renaming a verified channel
 *       removes the badge ({@link ChannelService#update}). Every step is audited.</li>
 * </ul>
 */
@Service
public class ChannelAdminService {
    public static final Set<String> CATEGORIES = Set.of("GOVERNMENT", "BUSINESS", "EDUCATION", "MEDIA", "PUBLIC_FIGURE", "ORGANIZATION", "OTHER");

    private final ChannelRepositories.Channels channels;
    private final ChannelRepositories.Admins admins;
    private final ChannelRepositories.Follows follows;
    private final ChannelRepositories.VerificationRequests requests;
    private final UserService users;
    private final CommunityVerificationService reviewers;
    private final RateLimiter rateLimiter;
    private final AuditService audit;
    private final ApplicationEventPublisher events;
    private final Clock clock;
    /** 23 Dec: payments behind paid requests (a rejected paid request is marked for refund). Optional for unit tests. */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private ChannelRepositories.VerificationPayments planPayments;

    public ChannelAdminService(ChannelRepositories.Channels channels, ChannelRepositories.Admins admins, ChannelRepositories.Follows follows,
                               ChannelRepositories.VerificationRequests requests, UserService users, CommunityVerificationService reviewers,
                               RateLimiter rateLimiter, AuditService audit, ApplicationEventPublisher events, Clock clock) {
        this.channels = channels; this.admins = admins; this.follows = follows; this.requests = requests; this.users = users;
        this.reviewers = reviewers; this.rateLimiter = rateLimiter; this.audit = audit; this.events = events; this.clock = clock;
    }

    public record FollowerView(UUID userId, String displayName, Instant avatarUpdatedAt, Instant followedAt, String role) {}
    public record VerificationApply(@NotBlank @Size(max = 120) String orgName, @NotBlank @Size(max = 24) String category,
                                    @Size(max = 200) String website, @Size(max = 200) String officialEmail, @Size(max = 1000) String note) {}
    public record Decision(boolean approve, @Size(max = 500) String note) {}
    /** A request as its channel's admins and reviewers see it. */
    public record RequestView(UUID id, UUID channelId, String channelName, long followers, String orgName, String category, String website,
                              String officialEmail, String note, String status, String reviewNote, String requestedByName,
                              Instant createdAt, Instant decidedAt, String plan) {}
    /** The channel's badge plus its latest request (null when none). */
    public record VerificationView(boolean verified, String verifiedOrgName, Instant verifiedAt, RequestView latest) {}

    // ---------------------------------------------------------------- followers

    @Transactional(readOnly = true)
    public PageResponse<FollowerView> followers(AuthenticatedUser me, UUID channelId, int page, int size) {
        Channel c = channel(channelId);
        requireAdmin(c.getId(), me.userId());
        var p = follows.findByChannelIdOrderByFollowedAtDesc(c.getId(), PageRequest.of(Math.max(page, 0), Math.min(Math.max(size, 1), 100)));
        Map<UUID, UserDtos.PublicProfile> profiles = users.publicProfiles(p.getContent().stream().map(f -> f.userId).toList());
        Map<UUID, String> roles = new HashMap<>();
        for (ChannelEntities.Admin a : admins.findByChannelId(c.getId())) roles.put(a.userId, a.role);
        audit.success(me.userId(), me.deviceId(), "CHANNEL_FOLLOWERS_VIEWED", "channel", c.getId().toString());
        return PageResponse.from(p, f -> {
            UserDtos.PublicProfile u = profiles.get(f.userId);
            // Names only: the follower list never carries phone numbers.
            return new FollowerView(f.userId, u == null ? "" : u.displayName(), u == null ? null : u.avatarUpdatedAt(), f.followedAt, roles.get(f.userId));
        });
    }

    // ---------------------------------------------------------------- verification: owner

    @Transactional(readOnly = true)
    public VerificationView verification(AuthenticatedUser me, UUID channelId) {
        Channel c = channel(channelId);
        requireAdmin(c.getId(), me.userId());
        return new VerificationView(c.isVerified(), c.getVerifiedOrgName(), c.getVerifiedAt(),
                requests.findFirstByChannelIdOrderByCreatedAtDesc(c.getId()).map(r -> view(r, c)).orElse(null));
    }

    @Transactional
    public VerificationView apply(AuthenticatedUser me, UUID channelId, VerificationApply req) {
        Channel c = channel(channelId);
        requireOwner(c, me.userId());
        rateLimiter.check("channel:verify:" + me.userId(), 5, Duration.ofDays(1));
        if (c.isVerified()) throw ApiException.invalidState("This channel is already verified.");
        if (requests.findFirstByChannelIdAndStatus(c.getId(), "PENDING").isPresent()) throw ApiException.invalidState("A request is already waiting for review.");
        String category = req.category().trim().toUpperCase(Locale.ROOT);
        if (!CATEGORIES.contains(category)) throw ApiException.badRequest("Choose a category.");
        String website = blankToNull(req.website());
        if (website != null) {
            if (!website.matches("(?i)https?://.+")) website = "https://" + website;
            if (!com.exiwave.circles.CircleService.websiteOk(website)) throw ApiException.badRequest("Enter a website address like example.com.");
        }
        String email = blankToNull(req.officialEmail());
        if (email != null && !email.matches("[^@\\s]{1,64}@[^@\\s]+\\.[^@\\s]{2,}")) throw ApiException.badRequest("Enter a valid e-mail address.");
        if (website == null && email == null) throw ApiException.badRequest("Add the organisation's website or an official e-mail address so a reviewer can check it.");
        var r = requests.save(new ChannelVerificationRequest(c.getId(), me.userId(), req.orgName().trim(), category, website,
                email == null ? null : email.toLowerCase(Locale.ROOT), blankToNull(req.note()), clock.instant()));
        audit.success(me.userId(), me.deviceId(), "CHANNEL_VERIFICATION_REQUESTED", "channel", c.getId().toString());
        return new VerificationView(false, null, null, view(r, c));
    }

    @Transactional
    public void cancel(AuthenticatedUser me, UUID channelId) {
        Channel c = channel(channelId);
        requireOwner(c, me.userId());
        var r = requests.findFirstByChannelIdAndStatus(c.getId(), "PENDING").orElseThrow(() -> ApiException.notFound("Request"));
        r.decide("CANCELLED", null, null, clock.instant());
        requests.save(r);
        audit.success(me.userId(), me.deviceId(), "CHANNEL_VERIFICATION_CANCELLED", "channel", c.getId().toString());
    }

    // ---------------------------------------------------------------- verification: reviewers

    @Transactional(readOnly = true)
    public PageResponse<RequestView> queue(AuthenticatedUser me, int page, int size) {
        requireReviewer(me);
        var p = requests.queue("PENDING", PageRequest.of(Math.max(page, 0), Math.min(Math.max(size, 1), 50)));
        return PageResponse.from(p, r -> view(r, channels.findById(r.getChannelId()).orElse(null)));
    }

    @Transactional
    public RequestView decide(AuthenticatedUser me, UUID requestId, Decision d) {
        requireReviewer(me);
        var r = requests.findById(requestId).orElseThrow(() -> ApiException.notFound("Request"));
        if (!r.isPending()) throw ApiException.invalidState("This request was already decided.");
        if (r.getRequestedBy().equals(me.userId())) throw ApiException.forbidden("You can't review your own request.");
        String note = blankToNull(d.note());
        if (!d.approve() && note == null) throw ApiException.badRequest("Say why the request was rejected — the owner sees this.");
        Channel c = channel(r.getChannelId());
        Instant now = clock.instant();
        r.decide(d.approve() ? "APPROVED" : "REJECTED", me.userId(), note, now);
        requests.save(r);
        if (d.approve()) {
            // 23 Dec: a paid request verifies until the plan ends; a free one has no end (as before).
            if (r.getPlan() != null) c.verifyUntil(r.getOrgName(), me.userId(), r.getPlan(), now.plus(ChannelPlanService.period(r.getPlan())), now);
            else c.verify(r.getOrgName(), me.userId(), now);
            channels.save(c);
        } else if (r.getPaymentId() != null && planPayments != null) {
            planPayments.findById(r.getPaymentId()).ifPresent(p -> { p.refundDue(); planPayments.save(p); });
        }
        audit.record(me.userId(), me.deviceId(), d.approve() ? "CHANNEL_VERIFIED" : "CHANNEL_VERIFICATION_REJECTED", "channel", c.getId().toString(), "SUCCESS", r.getId().toString());
        events.publishEvent(new DomainEvents.PushRequested(r.getRequestedBy(), null, "channel.verification", "cver:" + r.getId(),
                Map.of("channelId", c.getId().toString(), "channelName", c.getName(), "status", r.getStatus()), false, false));
        return view(r, c);
    }

    /** A reviewer removes a badge (e.g. after a complaint). */
    @Transactional
    public void revoke(AuthenticatedUser me, UUID channelId, String reason) {
        requireReviewer(me);
        Channel c = channel(channelId);
        if (!c.isVerified()) return;
        c.unverify(clock.instant());
        channels.save(c);
        audit.record(me.userId(), me.deviceId(), "CHANNEL_VERIFICATION_REVOKED", "channel", c.getId().toString(), "SUCCESS", reason == null ? "" : reason);
    }

    // ---------------------------------------------------------------- helpers

    private Channel channel(UUID id) {
        Channel c = channels.findById(id).orElseThrow(() -> ApiException.notFound("Channel"));
        if (c.isDeleted()) throw ApiException.notFound("Channel");
        return c;
    }

    private String role(UUID channelId, UUID userId) {
        return admins.findById(new ChannelEntities.MemberKey(channelId, userId)).map(a -> a.role).orElse(null);
    }

    private void requireAdmin(UUID channelId, UUID userId) {
        if (role(channelId, userId) == null) throw ApiException.forbidden("Only channel admins can do that.");
    }

    private void requireOwner(Channel c, UUID userId) {
        if (!"OWNER".equals(role(c.getId(), userId))) throw ApiException.forbidden("Only the channel's owner can do that.");
    }

    private void requireReviewer(AuthenticatedUser me) {
        if (!reviewers.rolesOf(me.userId()).contains(VerificationPolicy.Role.VERIFICATION_REVIEWER)) {
            audit.denied(me.userId(), me.deviceId(), "CHANNEL_VERIFICATION_REVIEW", "user", me.userId().toString(), "NOT_A_REVIEWER");
            throw ApiException.forbidden("Only verification reviewers can do that.");
        }
    }

    private RequestView view(ChannelVerificationRequest r, Channel c) {
        String by = Optional.ofNullable(users.publicProfiles(List.of(r.getRequestedBy())).get(r.getRequestedBy())).map(UserDtos.PublicProfile::displayName).orElse("");
        return new RequestView(r.getId(), r.getChannelId(), c == null ? "" : c.getName(), c == null ? 0 : follows.countByChannelId(c.getId()),
                r.getOrgName(), r.getCategory(), r.getWebsite(), r.getOfficialEmail(), r.getNote(), r.getStatus(), r.getReviewNote(), by,
                r.getCreatedAt(), r.getDecidedAt(), r.getPlan());
    }

    private static String blankToNull(String s) { return s == null || s.isBlank() ? null : s.trim(); }
}
