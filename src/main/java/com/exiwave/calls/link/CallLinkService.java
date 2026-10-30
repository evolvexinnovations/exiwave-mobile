package com.exiwave.calls.link;

import com.exiwave.calls.CallService;
import com.exiwave.calls.dto.CallDtos.LiveKitAccess;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.lifecycle.AccountDataEraser;
import com.exiwave.common.crypto.Hashing;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.contacts.RelationshipQuery;
import com.exiwave.identity.User;
import com.exiwave.identity.UserRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;

/**
 * Call links and scheduled calls (WhatsApp): create a voice or video link, share it, and anyone with
 * the link joins the same room. A scheduled call is a link with a start time; the apps show it in the
 * Calls tab and remind people locally. Media flows over the conference server (rooms are "clink-<id>").
 */
@Service
public class CallLinkService implements AccountDataEraser {
    public static final int MAX_ACTIVE_LINKS = 50;
    public static final int MAX_IN_CALL = 32;

    public record CreateLink(String media, String title, Instant scheduledAt) {}
    public record LinkView(UUID id, String token, String media, String title, Instant scheduledAt, Instant createdAt,
                           UUID creatorId, String creatorName, boolean mine, int inCall) {}
    public record JoinResult(LinkView link, LiveKitAccess access) {}

    private final CallLinkRepositories.Links links;
    private final CallLinkRepositories.Presences presences;
    private final CallService calls;
    private final UserRepository users;
    private final RelationshipQuery relationships;
    private final RateLimiter rateLimiter;
    private final Clock clock;

    public CallLinkService(CallLinkRepositories.Links links, CallLinkRepositories.Presences presences, CallService calls,
                           UserRepository users, RelationshipQuery relationships, RateLimiter rateLimiter, Clock clock) {
        this.links = links; this.presences = presences; this.calls = calls; this.users = users;
        this.relationships = relationships; this.rateLimiter = rateLimiter; this.clock = clock;
    }

    @Transactional
    public LinkView create(AuthenticatedUser me, CreateLink req) {
        rateLimiter.check("clink:create:" + me.userId(), 30, Duration.ofDays(1));
        String media = req == null || req.media() == null ? "video" : req.media().toLowerCase();
        if (!media.equals("video") && !media.equals("voice")) throw ApiException.badRequest("Choose voice or video.");
        String title = req == null || req.title() == null ? "" : req.title().strip();
        if (title.length() > 120) throw ApiException.badRequest("Keep the call name under 120 characters.");
        Instant now = clock.instant();
        Instant at = req == null ? null : req.scheduledAt();
        if (at != null) {
            if (at.isBefore(now.minus(Duration.ofMinutes(5)))) throw ApiException.badRequest("Pick a time in the future.");
            if (at.isAfter(now.plus(Duration.ofDays(366)))) throw ApiException.badRequest("Pick a time within the next year.");
        }
        if (links.countActive(me.userId()) >= MAX_ACTIVE_LINKS) throw ApiException.invalidState("You have too many call links. Delete some first.");
        CallLink link = links.save(new CallLink(Hashing.randomToken(18), me.userId(), media, title, at, now));
        return view(link, me.userId());
    }

    @Transactional(readOnly = true)
    public List<LinkView> mine(AuthenticatedUser me) {
        return links.mine(me.userId()).stream().map(l -> view(l, me.userId())).toList();
    }

    @Transactional(readOnly = true)
    public LinkView preview(AuthenticatedUser me, String token) {
        rateLimiter.check("clink:view:" + me.userId(), 120, Duration.ofHours(1));
        return view(usable(token, me.userId()), me.userId());
    }

    @Transactional
    public JoinResult join(AuthenticatedUser me, String token) {
        rateLimiter.check("clink:join:" + me.userId(), 60, Duration.ofHours(1));
        if (!calls.livekitEnabled()) throw ApiException.invalidState("Calls are not available right now.");
        CallLink link = usable(token, me.userId());
        Instant now = clock.instant();
        var key = new CallLink.PresenceKey(link.getId(), me.userId());
        CallLink.Presence p = presences.findById(key).orElse(null);
        boolean already = p != null && p.getLeftAt() == null;
        if (!already && presences.inCall(link.getId()).size() >= MAX_IN_CALL) throw ApiException.invalidState("This call is full.");
        if (p == null) p = new CallLink.Presence(link.getId(), me.userId(), now); else p.join(now);
        presences.save(p);
        LiveKitAccess access = calls.mintLiveKit("clink-" + link.getId(), me.userId().toString());
        return new JoinResult(view(link, me.userId()), access);
    }

    @Transactional
    public void leave(AuthenticatedUser me, String token) {
        links.findByToken(token).ifPresent(l -> presences.findById(new CallLink.PresenceKey(l.getId(), me.userId()))
                .ifPresent(p -> { p.leave(clock.instant()); presences.save(p); }));
    }

    @Transactional
    public void revoke(AuthenticatedUser me, UUID id) {
        CallLink link = links.findById(id).filter(l -> !l.isRevoked()).orElseThrow(() -> ApiException.notFound("Call link"));
        if (!link.getCreatorId().equals(me.userId())) throw ApiException.forbidden("Only the person who made this link can delete it.");
        link.revoke(clock.instant());
        links.save(link);
    }

    /** Revoked links and links whose creator blocked you (or you blocked them) look the same: not found. */
    private CallLink usable(String token, UUID viewer) {
        CallLink link = token == null ? null : links.findByToken(token).orElse(null);
        if (link == null || link.isRevoked()) throw ApiException.notFound("Call link");
        if (!link.getCreatorId().equals(viewer) && relationships.isBlockedEitherDirection(link.getCreatorId(), viewer))
            throw ApiException.notFound("Call link");
        return link;
    }

    private LinkView view(CallLink l, UUID viewer) {
        String name = users.findById(l.getCreatorId()).map(User::getDisplayName).orElse("");
        return new LinkView(l.getId(), l.getToken(), l.getMedia(), l.getTitle(), l.getScheduledAt(), l.getCreatedAt(),
                l.getCreatorId(), name, l.getCreatorId().equals(viewer), presences.inCall(l.getId()).size());
    }

    @Override public String domain() { return "call-links"; }

    @Override
    @Transactional
    public void eraseUserData(UUID userId) {
        presences.deleteByUserId(userId);
        links.revokeAllBy(userId, clock.instant());
    }
}
