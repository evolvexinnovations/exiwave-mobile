package com.exiwave.status;

import com.exiwave.common.audit.AuditService;
import com.exiwave.common.config.ExiWaveProperties;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import com.exiwave.common.events.DomainEvents;
import com.exiwave.common.lifecycle.AccountDataEraser;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.contacts.ContactRepository;
import com.exiwave.contacts.RelationshipQuery;
import com.exiwave.identity.DeviceRepository;
import com.exiwave.identity.User;
import com.exiwave.identity.UserRepository;
import com.exiwave.transfer.TransferService;
import jakarta.validation.constraints.*;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.data.domain.PageRequest;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.*;

/**
 * Status updates. Visibility: the author's contacts (CONTACTS), an explicit list (SELECTED) or
 * contacts minus a list (CONTACTS_EXCEPT); blocked users in either direction are never an audience.
 * Content is opaque ciphertext (the client encrypts for the audience with its own protocol) and is
 * deleted at expiry. The server stores who viewed a status for the author only.
 * <p>
 * Likes: a viewer may like a status (not their own). The author sees the like count and, per viewer,
 * whether they liked it; a new like notifies the author (push "status.like" + realtime frame).
 * <p>
 * Media: a photo/video status references one relay transfer (created with purpose "status", bytes
 * client-encrypted; the key travels inside the status ciphertext). On create the transfer is pinned to
 * the status so it lives exactly as long as the status and is downloadable only by the status audience;
 * it is freed when the status is deleted or expires.
 */
@Service
public class StatusService implements AccountDataEraser {
    private final StatusRepositories.Posts posts;
    private final StatusRepositories.Audiences audiences;
    private final StatusRepositories.Views views;
    private final ContactRepository contacts;
    private final RelationshipQuery relationships;
    private final DeviceRepository devices;
    private final RateLimiter rateLimiter;
    private final AuditService audit;
    private final ApplicationEventPublisher events;
    private final ExiWaveProperties props;
    private final Clock clock;
    private final StatusVisibility visibility;
    private final TransferService transfers;
    private final StatusRepositories.Likes likes;
    private final UserRepository users;

    // Admin Console → ExiWave App (4 Dec): app-wide switches. Optional so tests building this by hand still work.
    private com.exiwave.appadmin.FeatureSwitches features;
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void setFeatureSwitches(com.exiwave.appadmin.FeatureSwitches features) { this.features = features; }

    public StatusService(StatusRepositories.Posts posts, StatusRepositories.Audiences audiences, StatusRepositories.Views views,
                         ContactRepository contacts, RelationshipQuery relationships, DeviceRepository devices, RateLimiter rateLimiter,
                         AuditService audit, ApplicationEventPublisher events, ExiWaveProperties props, Clock clock,
                         StatusVisibility visibility, TransferService transfers, StatusRepositories.Likes likes, UserRepository users) {
        this.likes = likes;
        this.users = users;
        this.visibility = visibility;
        this.transfers = transfers;
        this.posts = posts;
        this.audiences = audiences;
        this.views = views;
        this.contacts = contacts;
        this.relationships = relationships;
        this.devices = devices;
        this.rateLimiter = rateLimiter;
        this.audit = audit;
        this.events = events;
        this.props = props;
        this.clock = clock;
    }

    public record CreateStatus(@NotBlank @Size(max = 32) @Pattern(regexp = "[a-z0-9-]+") String contentType, @NotBlank String ciphertext,
                               @NotNull @Pattern(regexp = "CONTACTS|SELECTED|CONTACTS_EXCEPT") String audience,
                               @Size(max = 500) List<UUID> audienceUserIds, @Min(60) @Max(86400) Integer ttlSeconds, UUID mediaTransferId,
                               /** "Allow sharing" (TC-253). Absent (older apps) = not shareable. */
                               Boolean allowShare,
                               /** 6 Dec: scheduled status — when it goes up (absent = now). At most 7 days ahead. */
                               Instant publishAt) {
        /** Text-only status (the original shape). */
        public CreateStatus(String contentType, String ciphertext, String audience, List<UUID> audienceUserIds, Integer ttlSeconds) {
            this(contentType, ciphertext, audience, audienceUserIds, ttlSeconds, null, null, null);
        }
        public CreateStatus(String contentType, String ciphertext, String audience, List<UUID> audienceUserIds, Integer ttlSeconds, UUID mediaTransferId) {
            this(contentType, ciphertext, audience, audienceUserIds, ttlSeconds, mediaTransferId, null, null);
        }
        public CreateStatus(String contentType, String ciphertext, String audience, List<UUID> audienceUserIds, Integer ttlSeconds, UUID mediaTransferId, Boolean allowShare) {
            this(contentType, ciphertext, audience, audienceUserIds, ttlSeconds, mediaTransferId, allowShare, null);
        }
    }
    static final Duration MAX_SCHEDULE_AHEAD = Duration.ofDays(7);
    /** Reshare someone's status to my own status (TC-253). Audience as for my own statuses; default CONTACTS. */
    public record ReshareRequest(@Pattern(regexp = "CONTACTS|SELECTED|CONTACTS_EXCEPT") String audience, @Size(max = 500) List<UUID> audienceUserIds) {}
    public record AllowShareRequest(@NotNull Boolean allowShare) {}
    /** {@code liked}: whether the caller liked it (added last, so older apps ignore it). */
    /**
     * TC-253 fields (last, so older apps ignore them): {@code allowShare} — may I reshare it (the original author's setting);
     * {@code reshareOf}/{@code originalAuthorId}/{@code originalCreatedAt} — set when this item is someone's reshare: the
     * ciphertext and media are then the ORIGINAL's.
     */
    public record StatusItem(UUID id, UUID authorId, String contentType, String ciphertext, Instant createdAt, Instant expiresAt, boolean viewed, UUID mediaTransferId,
                             boolean liked, boolean allowShare, UUID reshareOf, UUID originalAuthorId, Instant originalCreatedAt, String reaction) {}
    /**
     * The author's view: includes the ciphertext so the author's own devices can render their status (it is their own content).
     * {@code viewers} (ids only) stays for older apps; {@code views} carries when each person viewed it and whether they liked it.
     */
    public record OwnStatus(UUID id, String contentType, String ciphertext, String audience, Instant createdAt, Instant expiresAt, int viewCount, List<UUID> viewers, UUID mediaTransferId,
                            int likeCount, List<ViewEntry> views,
                            boolean allowShare, UUID reshareOf, UUID originalAuthorId, Instant originalCreatedAt) {}
    /** {@code emoji}: 30 Dec — the viewer's emoji reaction (null for a heart or no reaction); last, so older apps ignore it. */
    public record ViewEntry(UUID userId, Instant viewedAt, boolean liked, String emoji) {}
    public record LikeResult(boolean liked, long likeCount) {}
    /** 30 Dec: optional body of POST /status/{id}/like — an emoji reaction instead of the heart. */
    public record LikeRequest(@Size(max = 32) String emoji) {}

    /** A reaction is one short emoji: up to 8 code points, no letters, digits, spaces or control characters. */
    static String cleanEmoji(String e) {
        if (e == null || e.isBlank()) return null;
        String t = e.strip();
        if (t.length() > 32 || t.codePointCount(0, t.length()) > 8) throw ApiException.badRequest("Pick one emoji");
        boolean bad = t.codePoints().anyMatch(c -> Character.isLetterOrDigit(c) || Character.isWhitespace(c) || Character.isISOControl(c) || c < 0x2000 && c != 0x00A9 && c != 0x00AE);
        if (bad) throw ApiException.badRequest("Pick one emoji");
        return t;
    }

    static final String LIKE_TYPE = "status.like";

    @Transactional
    public OwnStatus create(AuthenticatedUser me, CreateStatus req) {
        if (features != null) features.require("STATUS_POST");
        rateLimiter.check("status:create:" + me.userId(), 50, Duration.ofDays(1));
        byte[] body;
        try { body = Base64.getDecoder().decode(req.ciphertext()); } catch (IllegalArgumentException e) { throw ApiException.badRequest("ciphertext must be base64."); }
        if (body.length > props.status().maxPayloadBytes()) throw new ApiException(ErrorCode.PAYLOAD_TOO_LARGE, "Status too large.");
        Instant now = clock.instant();
        Duration ttl = req.ttlSeconds() == null ? props.status().ttl() : Duration.ofSeconds(req.ttlSeconds());
        if (ttl.compareTo(props.status().ttl()) > 0) ttl = props.status().ttl();
        // 6 Dec: a scheduled status is one whose start is in the future. Until then only the author sees it (feed,
        // view, like and reshare all require it to have started), and its 24 hours count from the start.
        Instant start = now;
        if (req.publishAt() != null && req.publishAt().isAfter(now.plusSeconds(30))) {
            if (req.publishAt().isAfter(now.plus(MAX_SCHEDULE_AHEAD))) throw ApiException.badRequest("A status can be scheduled up to 7 days ahead.");
            start = req.publishAt();
        }
        boolean scheduled = start.isAfter(now);
        StatusPost draft = new StatusPost(me.userId(), req.contentType(), body, req.audience(), start, start.plus(ttl));
        draft.setAllowShare(Boolean.TRUE.equals(req.allowShare()));
        if (scheduled) draft.markGoLivePending();
        if (req.mediaTransferId() != null) {
            // Validates ownership/state and aligns the relay blob's lifetime with this status (rolls back the post if it fails).
            transfers.pinToStatus(me.userId(), req.mediaTransferId(), draft.getId(), draft.getExpiresAt());
            draft.attachMedia(req.mediaTransferId());
        }
        StatusPost p = posts.save(draft);
        List<UUID> list = req.audienceUserIds() == null ? List.of() : req.audienceUserIds();
        if (!"CONTACTS".equals(req.audience())) {
            if (list.isEmpty() && "SELECTED".equals(req.audience())) throw ApiException.badRequest("Select at least one person.");
            for (UUID u : new LinkedHashSet<>(list)) audiences.save(new StatusAudience(p.getId(), u));
        }
        // A scheduled one isn't announced now (it isn't visible yet): the go-live job announces it when it starts.
        if (!scheduled) announceToAudience(p);
        audit.success(me.userId(), me.deviceId(), scheduled ? "STATUS_SCHEDULED" : "STATUS_CREATED", "status", p.getId().toString());
        return own(p, null);
    }

    /** The audience's devices refresh their Status list (same as for a status posted now). */
    private void announceToAudience(StatusPost p) {
        for (UUID viewer : resolveAudience(p)) {
            devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(viewer).forEach(d ->
                    events.publishEvent(new DomainEvents.RealtimeFrame(viewer, d.getId(), "status.new", Map.of("statusId", p.getId().toString(), "authorId", p.getAuthorId().toString()))));
        }
    }

    static final String LIVE_TYPE = "status.live";

    /**
     * 6 Dec (owner: "when a scheduled status goes live, contacts get no alert"): every few seconds, announce the
     * scheduled statuses whose time has come — to the audience exactly as a status posted now (their Status list
     * updates live), and to the author: "Your scheduled status is now live" (push + frame). Each one is claimed
     * with a conditional update, so it is announced once even with several servers. One deleted or already
     * expired before its time is only cleared, never announced.
     */
    @Scheduled(fixedDelayString = "${exiwave.status.go-live-interval:PT15S}", initialDelayString = "PT20S")
    public void goLiveJob() { announceDue(); }

    /** @return how many were announced (tests call this directly). */
    @Transactional
    public int announceDue() {
        Instant now = clock.instant();
        int announced = 0;
        for (UUID id : posts.dueToGoLive(now, PageRequest.of(0, 200))) {
            if (posts.claimGoLive(id) != 1) continue;
            StatusPost p = posts.findById(id).orElse(null);
            if (p == null || !p.isVisible(now)) continue;
            announceToAudience(p);
            Map<String, String> data = Map.of("statusId", p.getId().toString());
            events.publishEvent(new DomainEvents.PushRequested(p.getAuthorId(), null, LIVE_TYPE, "slive:" + p.getId(), data, false, false));
            devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(p.getAuthorId()).forEach(d ->
                    events.publishEvent(new DomainEvents.RealtimeFrame(p.getAuthorId(), d.getId(), LIVE_TYPE, data)));
            announced++;
        }
        return announced;
    }

    /**
     * Reshare a status I can see to my own status (TC-253). Rules, all checked here:
     *  - the ORIGINAL author allows sharing it (a reshare of a reshare goes back to the original);
     *  - I can see the original myself, it is live, and it isn't mine;
     *  - one reshare per person per original (repeated taps return the same one);
     *  - it stores no copy: it points at the original and lives no longer than it;
     *  - it is shown only to people in MY audience who may ALSO see the original (private content never
     *    reaches anyone the author didn't allow).
     */
    @Transactional
    public OwnStatus reshare(AuthenticatedUser me, UUID statusId, ReshareRequest req) {
        if (features != null) features.require("STATUS_POST");
        rateLimiter.check("status:reshare:" + me.userId(), 50, Duration.ofDays(1));
        Instant now = clock.instant();
        StatusPost seen = visibleTo(me, statusId);
        StatusPost root = seen.isReshare() ? liveOriginal(seen).orElseThrow(() -> ApiException.notFound("Status")) : seen;
        if (root.getAuthorId().equals(me.userId())) throw ApiException.badRequest("This is your own status.");
        if (!canView(root, me.userId())) throw ApiException.notFound("Status");
        if (!root.isAllowShare()) throw ApiException.forbidden("The author doesn't allow sharing this status.");
        List<StatusPost> existing = posts.reshareBy(me.userId(), root.getId());
        if (!existing.isEmpty()) return own(existing.get(0), root);
        String audience = req == null || req.audience() == null ? "CONTACTS" : req.audience();
        List<UUID> list = req == null || req.audienceUserIds() == null ? List.of() : req.audienceUserIds();
        if ("SELECTED".equals(audience) && list.isEmpty()) throw ApiException.badRequest("Select at least one person.");
        StatusPost r = new StatusPost(me.userId(), root.getContentType(), new byte[0], audience, now, root.getExpiresAt());
        r.markReshareOf(root);
        StatusPost saved = posts.save(r);
        if (!"CONTACTS".equals(audience)) for (UUID u : new LinkedHashSet<>(list)) audiences.save(new StatusAudience(saved.getId(), u));
        for (UUID viewer : resolveAudience(saved)) {
            if (!canView(root, viewer)) continue;
            devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(viewer).forEach(d ->
                    events.publishEvent(new DomainEvents.RealtimeFrame(viewer, d.getId(), "status.new", Map.of("statusId", saved.getId().toString(), "authorId", me.userId().toString()))));
        }
        // The original author learns who reshared it (in-app only; ids, the app shows the name).
        devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(root.getAuthorId()).forEach(d ->
                events.publishEvent(new DomainEvents.RealtimeFrame(root.getAuthorId(), d.getId(), "status.reshared",
                        Map.of("statusId", root.getId().toString(), "userId", me.userId().toString()))));
        audit.success(me.userId(), me.deviceId(), "STATUS_RESHARED", "status", saved.getId() + ":" + root.getId());
        return own(saved, root);
    }

    /** Switch "Allow sharing" on my live statuses (the setting also applies to new ones, sent with each). */
    @Transactional
    public Map<String, Integer> setAllowShare(AuthenticatedUser me, boolean on) {
        int n = posts.setAllowShareForActive(me.userId(), on, clock.instant());
        audit.record(me.userId(), me.deviceId(), "STATUS_ALLOW_SHARE", "status", me.userId().toString(), "SUCCESS", on ? "on" : "off");
        return Map.of("updated", n);
    }

    /** The original behind a reshare, while it is live and its author still allows sharing. */
    private Optional<StatusPost> liveOriginal(StatusPost reshare) {
        if (!reshare.isReshare()) return Optional.of(reshare);
        Instant now = clock.instant();
        return posts.findById(reshare.getReshareOf()).filter(o -> o.isVisible(now) && o.isAllowShare());
    }

    /**
     * Whether a viewer may see this status. A reshare needs BOTH: the resharer's audience includes the viewer,
     * and the viewer may see the original (author's contacts, audience rule, no block) — and sharing still on.
     */
    private boolean canSee(StatusPost p, UUID viewer) {
        if (!canView(p, viewer)) return false;
        if (!p.isReshare()) return true;
        return liveOriginal(p).map(o -> canView(o, viewer)).orElse(false);
    }

    /** Everyone allowed to see a status: audience rule, minus blocks, minus people who aren't the author's contacts. */
    List<UUID> resolveAudience(StatusPost p) {
        List<UUID> contactIds = contacts.findByOwnerIdOrderByCreatedAtDesc(p.getAuthorId(), PageRequest.of(0, 5000)).getContent()
                .stream().map(c -> c.getContactUserId()).toList();
        Set<UUID> listed = new HashSet<>();
        audiences.findByStatusId(p.getId()).forEach(a -> listed.add(a.getUserId()));
        List<UUID> base = switch (p.getAudience()) {
            case "SELECTED" -> contactIds.stream().filter(listed::contains).toList();
            case "CONTACTS_EXCEPT" -> contactIds.stream().filter(u -> !listed.contains(u)).toList();
            default -> contactIds;
        };
        Set<UUID> blocked = relationships.blockedEitherDirectionAmong(p.getAuthorId(), base);
        return base.stream().filter(u -> !blocked.contains(u)).toList();
    }

    boolean canView(StatusPost p, UUID viewer) { return visibility.canView(p, viewer); }

    @Transactional(readOnly = true)
    public List<OwnStatus> mine(AuthenticatedUser me) {
        List<OwnStatus> out = new ArrayList<>();
        for (StatusPost p : posts.activeByAuthor(me.userId(), clock.instant())) {
            if (!p.isReshare()) { out.add(own(p, null)); continue; }
            // A reshare whose original was deleted, expired, made unshareable or hidden from me isn't shown any more.
            liveOriginal(p).filter(o -> canView(o, me.userId())).ifPresent(o -> out.add(own(p, o)));
        }
        return out;
    }

    /** Active statuses of my contacts that I am allowed to see, plus official ExiWave announcements (everyone). */
    @Transactional(readOnly = true)
    public List<StatusItem> feed(AuthenticatedUser me, int limit) {
        Instant now = clock.instant();
        List<UUID> myContacts = contacts.findByOwnerIdOrderByCreatedAtDesc(me.userId(), PageRequest.of(0, 5000)).getContent()
                .stream().map(c -> c.getContactUserId()).toList();
        List<StatusPost> shown = new ArrayList<>();
        // 8 Dec (owner): "if any new feature launches it posts status which can be viewed by all users" - these
        // reach every user, so they're fetched independently of the contacts list below (which can be empty).
        for (StatusPost p : posts.activeEveryone(now, PageRequest.of(0, 5))) {
            if (p.getAuthorId().equals(me.userId()) || !canSee(p, me.userId())) continue;
            shown.add(p);
        }
        if (!myContacts.isEmpty()) {
            for (StatusPost p : posts.activeByAuthors(myContacts, now, PageRequest.of(0, Math.min(Math.max(limit, 1), 200) * 2))) {
                if (!canSee(p, me.userId())) continue;
                shown.add(p);
                if (shown.size() >= limit) break;
            }
        }
        if (shown.isEmpty()) return List.of();
        Map<UUID, StatusLike> liked = new HashMap<>();
        likes.reactionsAmong(me.userId(), shown.stream().map(StatusPost::getId).toList()).forEach(l -> liked.put(l.getStatusId(), l));
        List<StatusItem> out = new ArrayList<>();
        for (StatusPost p : shown) {
            StatusLike mine = liked.get(p.getId());
            out.add(item(p, views.existsById(new StatusView.Key(p.getId(), me.userId())), mine != null, mine == null ? null : mine.getEmoji()));
        }
        return out;
    }

    @Transactional
    public StatusItem view(AuthenticatedUser me, UUID statusId) {
        StatusPost p = visibleTo(me, statusId);
        if (!p.getAuthorId().equals(me.userId())) recordView(p.getId(), me.userId());
        StatusLike mine = likes.findById(new StatusLike.Key(p.getId(), me.userId())).orElse(null);
        return item(p, true, mine != null, mine == null ? null : mine.getEmoji());
    }

    /** A feed item; a reshare carries the original's content, media and attribution. */
    private StatusItem item(StatusPost p, boolean viewed, boolean liked, String reaction) {
        StatusPost src = p.isReshare() ? liveOriginal(p).orElse(null) : p;
        if (src == null) throw ApiException.notFound("Status");
        return new StatusItem(p.getId(), p.getAuthorId(), src.getContentType(), Base64.getEncoder().encodeToString(src.getCiphertext()),
                p.getCreatedAt(), p.getExpiresAt(), viewed, src.getMediaTransferId(), liked,
                src.isAllowShare(), p.getReshareOf(), p.getOriginalAuthorId(), p.isReshare() ? src.getCreatedAt() : null, reaction);
    }

    /**
     * Like a status I can see (idempotent). Liking also counts as viewing it. Only a new like notifies the author:
     * a push (generic text — the app shows who from the ids) and a realtime frame to each of the author's devices.
     */
    @Transactional
    public LikeResult like(AuthenticatedUser me, UUID statusId) { return like(me, statusId, null); }

    /** 30 Dec: like with an emoji reaction (null = heart). Changing the emoji updates it without a second notification. */
    @Transactional
    public LikeResult like(AuthenticatedUser me, UUID statusId, String emoji) {
        rateLimiter.check("status:like:" + me.userId(), 500, Duration.ofDays(1));
        String e = cleanEmoji(emoji);
        StatusPost p = likeable(me, statusId);
        Instant now = clock.instant();
        recordView(p.getId(), me.userId());
        boolean added = likes.insertReactionIfAbsent(p.getId(), me.userId(), now, e) == 1;
        if (!added) likes.setEmoji(p.getId(), me.userId(), e); // a heart after an emoji goes back to the heart, and vice versa
        if (added) notifyLike(p, me.userId());
        return new LikeResult(true, likes.countByStatusId(p.getId()));
    }

    /** Take back a like (idempotent). Nobody is notified. */
    @Transactional
    public LikeResult unlike(AuthenticatedUser me, UUID statusId) {
        rateLimiter.check("status:like:" + me.userId(), 500, Duration.ofDays(1));
        StatusPost p = likeable(me, statusId);
        likes.deleteLike(p.getId(), me.userId());
        return new LikeResult(false, likes.countByStatusId(p.getId()));
    }

    private StatusPost visibleTo(AuthenticatedUser me, UUID statusId) {
        StatusPost p = posts.findById(statusId).filter(x -> x.isVisible(clock.instant())).orElseThrow(() -> ApiException.notFound("Status"));
        if (!canSee(p, me.userId())) throw ApiException.notFound("Status");
        return p;
    }

    private StatusPost likeable(AuthenticatedUser me, UUID statusId) {
        StatusPost p = visibleTo(me, statusId);
        if (p.getAuthorId().equals(me.userId())) throw ApiException.badRequest("You can't like your own status.");
        return p;
    }

    private void recordView(UUID statusId, UUID viewerId) {
        if (!views.existsById(new StatusView.Key(statusId, viewerId))) views.save(new StatusView(statusId, viewerId, clock.instant()));
    }

    private void notifyLike(StatusPost p, UUID likerId) {
        UUID author = p.getAuthorId();
        Map<String, String> pushData = likePushData(p.getId(), likerId);
        events.publishEvent(new DomainEvents.PushRequested(author, null, LIKE_TYPE, "slike:" + p.getId() + ":" + likerId, pushData, false, false));
        // In-app frame over the author's own socket: may carry the liker's profile name (the author can see it anyway).
        Map<String, String> frame = new LinkedHashMap<>(pushData);
        frame.put("likerName", users.findById(likerId).map(User::getDisplayName).filter(n -> n != null && !n.isBlank()).orElse(""));
        devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(author).forEach(d ->
                events.publishEvent(new DomainEvents.RealtimeFrame(author, d.getId(), LIKE_TYPE, frame)));
    }

    /**
     * Push data for a like: ids only. Like every other person-to-person push (calls, messages, invites), it carries no
     * personal name — the text passes through Expo/FCM/APNs and shows on the lock screen; the app resolves the liker
     * from {@code likerId} against its own contacts.
     */
    static Map<String, String> likePushData(UUID statusId, UUID likerId) {
        return Map.of("statusId", statusId.toString(), "likerId", likerId.toString());
    }

    @Transactional
    public void delete(AuthenticatedUser me, UUID statusId) {
        StatusPost p = posts.findById(statusId).orElseThrow(() -> ApiException.notFound("Status"));
        if (!p.getAuthorId().equals(me.userId())) throw ApiException.notFound("Status");
        p.delete(clock.instant());
        posts.save(p);
        // Deleting an original removes everyone's reshares of it (they never had a copy).
        if (!p.isReshare()) for (StatusPost r : posts.resharesOf(p.getId())) { r.delete(clock.instant()); posts.save(r); }
        if (p.getMediaTransferId() != null) transfers.releaseStatusMedia(List.of(p.getId()));   // free the photo/video right away
        audit.success(me.userId(), me.deviceId(), "STATUS_DELETED", "status", p.getId().toString());
    }

    /** Admin Console → ExiWave App: ExiWave removes a reported status (and its reshares). Caller checks role + reason. */
    @Transactional
    public boolean adminRemove(UUID statusId) {
        StatusPost p = posts.findById(statusId).orElse(null);
        if (p == null || !p.isVisible(clock.instant())) return false;
        p.delete(clock.instant());
        posts.save(p);
        if (!p.isReshare()) for (StatusPost r : posts.resharesOf(p.getId())) { r.delete(clock.instant()); posts.save(r); }
        if (p.getMediaTransferId() != null) transfers.releaseStatusMedia(List.of(p.getId()));
        return true;
    }

    @Transactional
    public int expire(int batch) {
        List<UUID> ids = posts.expiredIds(clock.instant(), PageRequest.of(0, batch));
        if (ids.isEmpty()) return 0;
        transfers.releaseStatusMedia(ids);   // the transfer job would catch these too (same expiry); be explicit so blobs never outlive posts
        return posts.deleteByIds(ids);
    }

    /** {@code original}: for a reshare, the original it shows (its content and media are served); null otherwise. */
    private OwnStatus own(StatusPost p, StatusPost original) {
        List<StatusView> v = views.findByStatusId(p.getId());
        List<StatusLike> l = likes.findByStatusId(p.getId());
        StatusPost src = original != null ? original : p;
        return new OwnStatus(p.getId(), src.getContentType(), Base64.getEncoder().encodeToString(src.getCiphertext()), p.getAudience(), p.getCreatedAt(), p.getExpiresAt(), v.size(),
                v.stream().map(StatusView::getViewerId).toList(), src.getMediaTransferId(), l.size(), viewEntries(v, l),
                src.isAllowShare(), p.getReshareOf(), p.getOriginalAuthorId(), original != null ? original.getCreatedAt() : null);
    }

    /** Viewers (oldest first) with whether each liked; a like whose view row is missing still shows (as viewed when liked). */
    static List<ViewEntry> viewEntries(List<StatusView> v, List<StatusLike> l) {
        Map<UUID, StatusLike> liked = new HashMap<>();
        l.forEach(x -> liked.put(x.getUserId(), x));
        Map<UUID, ViewEntry> out = new LinkedHashMap<>();
        v.stream().sorted(Comparator.comparing(StatusView::getViewedAt))
                .forEach(x -> { StatusLike k = liked.get(x.getViewerId());
                    out.put(x.getViewerId(), new ViewEntry(x.getViewerId(), x.getViewedAt(), k != null, k == null ? null : k.getEmoji())); });
        liked.forEach((u, k) -> out.putIfAbsent(u, new ViewEntry(u, k.getLikedAt(), true, k.getEmoji())));
        return List.copyOf(out.values());
    }

    @Override
    public String domain() { return "status"; }

    @Override
    public void eraseUserData(UUID userId) {
        List<UUID> ids = posts.idsByAuthor(userId);
        if (!ids.isEmpty()) { transfers.releaseStatusMedia(ids); posts.deleteByIds(ids); }
        views.deleteByViewer(userId);
        likes.deleteByUser(userId);
    }
}
