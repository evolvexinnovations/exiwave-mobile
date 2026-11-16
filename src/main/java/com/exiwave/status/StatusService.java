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
                               @Size(max = 500) List<UUID> audienceUserIds, @Min(60) @Max(86400) Integer ttlSeconds, UUID mediaTransferId) {
        /** Text-only status (the original shape). */
        public CreateStatus(String contentType, String ciphertext, String audience, List<UUID> audienceUserIds, Integer ttlSeconds) {
            this(contentType, ciphertext, audience, audienceUserIds, ttlSeconds, null);
        }
    }
    /** {@code liked}: whether the caller liked it (added last, so older apps ignore it). */
    public record StatusItem(UUID id, UUID authorId, String contentType, String ciphertext, Instant createdAt, Instant expiresAt, boolean viewed, UUID mediaTransferId,
                             boolean liked) {}
    /**
     * The author's view: includes the ciphertext so the author's own devices can render their status (it is their own content).
     * {@code viewers} (ids only) stays for older apps; {@code views} carries when each person viewed it and whether they liked it.
     */
    public record OwnStatus(UUID id, String contentType, String ciphertext, String audience, Instant createdAt, Instant expiresAt, int viewCount, List<UUID> viewers, UUID mediaTransferId,
                            int likeCount, List<ViewEntry> views) {}
    public record ViewEntry(UUID userId, Instant viewedAt, boolean liked) {}
    public record LikeResult(boolean liked, long likeCount) {}

    static final String LIKE_TYPE = "status.like";

    @Transactional
    public OwnStatus create(AuthenticatedUser me, CreateStatus req) {
        rateLimiter.check("status:create:" + me.userId(), 50, Duration.ofDays(1));
        byte[] body;
        try { body = Base64.getDecoder().decode(req.ciphertext()); } catch (IllegalArgumentException e) { throw ApiException.badRequest("ciphertext must be base64."); }
        if (body.length > props.status().maxPayloadBytes()) throw new ApiException(ErrorCode.PAYLOAD_TOO_LARGE, "Status too large.");
        Instant now = clock.instant();
        Duration ttl = req.ttlSeconds() == null ? props.status().ttl() : Duration.ofSeconds(req.ttlSeconds());
        if (ttl.compareTo(props.status().ttl()) > 0) ttl = props.status().ttl();
        StatusPost draft = new StatusPost(me.userId(), req.contentType(), body, req.audience(), now, now.plus(ttl));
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
        for (UUID viewer : resolveAudience(p)) {
            devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(viewer).forEach(d ->
                    events.publishEvent(new DomainEvents.RealtimeFrame(viewer, d.getId(), "status.new", Map.of("statusId", p.getId().toString(), "authorId", me.userId().toString()))));
        }
        audit.success(me.userId(), me.deviceId(), "STATUS_CREATED", "status", p.getId().toString());
        return own(p);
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
        return posts.activeByAuthor(me.userId(), clock.instant()).stream().map(this::own).toList();
    }

    /** Active statuses of my contacts that I am allowed to see. */
    @Transactional(readOnly = true)
    public List<StatusItem> feed(AuthenticatedUser me, int limit) {
        Instant now = clock.instant();
        List<UUID> myContacts = contacts.findByOwnerIdOrderByCreatedAtDesc(me.userId(), PageRequest.of(0, 5000)).getContent()
                .stream().map(c -> c.getContactUserId()).toList();
        if (myContacts.isEmpty()) return List.of();
        List<StatusPost> shown = new ArrayList<>();
        for (StatusPost p : posts.activeByAuthors(myContacts, now, PageRequest.of(0, Math.min(Math.max(limit, 1), 200) * 2))) {
            if (!canView(p, me.userId())) continue;
            shown.add(p);
            if (shown.size() >= limit) break;
        }
        if (shown.isEmpty()) return List.of();
        Set<UUID> liked = new HashSet<>(likes.likedAmong(me.userId(), shown.stream().map(StatusPost::getId).toList()));
        List<StatusItem> out = new ArrayList<>();
        for (StatusPost p : shown) {
            out.add(new StatusItem(p.getId(), p.getAuthorId(), p.getContentType(), Base64.getEncoder().encodeToString(p.getCiphertext()),
                    p.getCreatedAt(), p.getExpiresAt(), views.existsById(new StatusView.Key(p.getId(), me.userId())), p.getMediaTransferId(),
                    liked.contains(p.getId())));
        }
        return out;
    }

    @Transactional
    public StatusItem view(AuthenticatedUser me, UUID statusId) {
        StatusPost p = visibleTo(me, statusId);
        if (!p.getAuthorId().equals(me.userId())) recordView(p.getId(), me.userId());
        return new StatusItem(p.getId(), p.getAuthorId(), p.getContentType(), Base64.getEncoder().encodeToString(p.getCiphertext()),
                p.getCreatedAt(), p.getExpiresAt(), true, p.getMediaTransferId(), likes.existsById(new StatusLike.Key(p.getId(), me.userId())));
    }

    /**
     * Like a status I can see (idempotent). Liking also counts as viewing it. Only a new like notifies the author:
     * a push (generic text — the app shows who from the ids) and a realtime frame to each of the author's devices.
     */
    @Transactional
    public LikeResult like(AuthenticatedUser me, UUID statusId) {
        rateLimiter.check("status:like:" + me.userId(), 500, Duration.ofDays(1));
        StatusPost p = likeable(me, statusId);
        Instant now = clock.instant();
        recordView(p.getId(), me.userId());
        boolean added = likes.insertIfAbsent(p.getId(), me.userId(), now) == 1;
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
        if (!canView(p, me.userId())) throw ApiException.notFound("Status");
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
        if (p.getMediaTransferId() != null) transfers.releaseStatusMedia(List.of(p.getId()));   // free the photo/video right away
        audit.success(me.userId(), me.deviceId(), "STATUS_DELETED", "status", p.getId().toString());
    }

    @Transactional
    public int expire(int batch) {
        List<UUID> ids = posts.expiredIds(clock.instant(), PageRequest.of(0, batch));
        if (ids.isEmpty()) return 0;
        transfers.releaseStatusMedia(ids);   // the transfer job would catch these too (same expiry); be explicit so blobs never outlive posts
        return posts.deleteByIds(ids);
    }

    private OwnStatus own(StatusPost p) {
        List<StatusView> v = views.findByStatusId(p.getId());
        List<StatusLike> l = likes.findByStatusId(p.getId());
        return new OwnStatus(p.getId(), p.getContentType(), Base64.getEncoder().encodeToString(p.getCiphertext()), p.getAudience(), p.getCreatedAt(), p.getExpiresAt(), v.size(),
                v.stream().map(StatusView::getViewerId).toList(), p.getMediaTransferId(), l.size(), viewEntries(v, l));
    }

    /** Viewers (oldest first) with whether each liked; a like whose view row is missing still shows (as viewed when liked). */
    static List<ViewEntry> viewEntries(List<StatusView> v, List<StatusLike> l) {
        Map<UUID, Instant> liked = new HashMap<>();
        l.forEach(x -> liked.put(x.getUserId(), x.getLikedAt()));
        Map<UUID, ViewEntry> out = new LinkedHashMap<>();
        v.stream().sorted(Comparator.comparing(StatusView::getViewedAt))
                .forEach(x -> out.put(x.getViewerId(), new ViewEntry(x.getViewerId(), x.getViewedAt(), liked.containsKey(x.getViewerId()))));
        liked.forEach((u, at) -> out.putIfAbsent(u, new ViewEntry(u, at, true)));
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
