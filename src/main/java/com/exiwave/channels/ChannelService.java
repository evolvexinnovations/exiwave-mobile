package com.exiwave.channels;

import com.exiwave.common.api.PageResponse;
import com.exiwave.common.audit.AuditService;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.events.DomainEvents;
import com.exiwave.common.lifecycle.AccountDataEraser;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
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
import java.util.stream.Collectors;

/**
 * Channels (WhatsApp): a one-way broadcast that people follow. Admins post text, a link and an image;
 * followers read, react with an emoji and forward posts into their own chats. Admins see only the
 * follower COUNT here; since 3 Dec (owner) the owner and admins can list followers by name in
 * {@link ChannelAdminService} (never phone numbers), and followers are told so. Followers never see each other.
 * Channel posts are not end-to-end encrypted — they're meant to be public — and the app says so.
 */
@Service
public class ChannelService implements AccountDataEraser {
    static final long MAX_IMAGE = 5L * 1024 * 1024;
    static final Set<String> IMAGE_TYPES = Set.of("image/jpeg", "image/png", "image/webp");
    static final int MAX_OWNED = 20;
    static final int MAX_ADMINS = 16;

    private final ChannelRepositories.Channels channels;
    private final ChannelRepositories.Admins admins;
    private final ChannelRepositories.Follows follows;
    private final ChannelRepositories.Posts posts;
    private final ChannelRepositories.Reactions reactions;
    private final RateLimiter rateLimiter;
    private final AuditService audit;
    private final ApplicationEventPublisher events;
    private final Clock clock;

    // Admin Console → ExiWave App (4 Dec): app-wide switches. Optional so tests building this by hand still work.
    private com.exiwave.appadmin.FeatureSwitches features;
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void setFeatureSwitches(com.exiwave.appadmin.FeatureSwitches features) { this.features = features; }

    public ChannelService(ChannelRepositories.Channels channels, ChannelRepositories.Admins admins, ChannelRepositories.Follows follows,
                          ChannelRepositories.Posts posts, ChannelRepositories.Reactions reactions, RateLimiter rateLimiter,
                          AuditService audit, ApplicationEventPublisher events, Clock clock) {
        this.channels = channels; this.admins = admins; this.follows = follows; this.posts = posts; this.reactions = reactions;
        this.rateLimiter = rateLimiter; this.audit = audit; this.events = events; this.clock = clock;
    }

    public record CreateChannel(@NotBlank @Size(max = 100) String name, @Size(max = 500) String description) {}
    public record UpdateChannel(@Size(max = 100) String name, @Size(max = 500) String description) {}
    public record CreatePost(@Size(max = 4000) String text, @Size(max = 1000) String linkUrl) {}
    public record SetMuted(boolean muted) {}
    public record React(@NotBlank @Size(max = 16) String emoji) {}
    public record AddAdmin(UUID userId) {}

    /** {@code myRole}: OWNER / ADMIN / null. {@code following}/{@code muted} are about the viewer. */
    /** {@code closedAt}: set when the owner deleted the channel — only its owner/admins still see it, and can reopen it. */
    public record ChannelView(UUID id, String name, String description, boolean verified, long followers, String myRole,
                              boolean following, boolean muted, Instant lastPostAt, Instant createdAt, Instant closedAt,
                              /* 3 Dec (added last): whose verified badge this is. */
                              String verifiedOrgName) {}
    public record PostView(UUID id, UUID channelId, String text, String linkUrl, boolean hasImage, Map<String, Long> reactions,
                           String myReaction, Instant createdAt, Instant editedAt,
                           /* 11 Dec: official announcements' image/video (public link); null on every other post. */
                           String mediaUrl, String mediaType) {}

    // ------------------------------------------------------------------ channels

    @Transactional
    public ChannelView create(AuthenticatedUser me, CreateChannel req) {
        if (features != null) features.require("CHANNEL_CREATE");
        rateLimiter.check("channel:create:" + me.userId(), 5, Duration.ofDays(1));
        if (channels.countOwned(me.userId()) >= MAX_OWNED) throw ApiException.badRequest("You can own up to " + MAX_OWNED + " channels.");
        Instant now = clock.instant();
        Channel c = channels.save(new Channel(req.name().trim(), req.description() == null ? "" : req.description().trim(), me.userId(), now));
        admins.save(new ChannelEntities.Admin(c.getId(), me.userId(), "OWNER", now));
        follows.save(new ChannelEntities.Follow(c.getId(), me.userId(), now));
        audit.success(me.userId(), me.deviceId(), "CHANNEL_CREATED", "channel", c.getId().toString());
        return view(c, me.userId());
    }

    @Transactional(readOnly = true)
    public PageResponse<ChannelView> directory(AuthenticatedUser me, String q, int page, int size) {
        var p = channels.directory(q == null ? "" : q.trim(), PageRequest.of(page, Math.min(Math.max(size, 1), 50)));
        return PageResponse.from(p, c -> view(c, me.userId()));
    }

    /** Channels I follow (incl. the ones I run), newest activity first. */
    @Transactional(readOnly = true)
    public List<ChannelView> mine(AuthenticatedUser me) {
        return follows.findByUserId(me.userId()).stream()
                // A deleted channel stays visible to its owner/admins (marked closed) so they can reopen it (2 Dec).
                .map(f -> channels.findById(f.channelId).filter(c -> !c.isDeleted() || role(c.getId(), me.userId()) != null).map(c -> view(c, me.userId())).orElse(null))
                .filter(Objects::nonNull)
                .sorted(Comparator.comparing((ChannelView v) -> v.lastPostAt() == null ? v.createdAt() : v.lastPostAt()).reversed())
                .toList();
    }

    @Transactional(readOnly = true)
    public ChannelView get(AuthenticatedUser me, UUID id) {
        Channel c = channels.findById(id).orElseThrow(() -> ApiException.notFound("Channel"));
        // Closed channels: only their owner/admins can open them (to reopen); everyone else gets "not found".
        if (c.isDeleted() && role(id, me.userId()) == null) throw ApiException.notFound("Channel");
        return view(c, me.userId());
    }

    /**
     * Reopen a channel the owner deleted (2 Dec). Owner or admins only; it becomes public again with its followers
     * and posts. The owner's channel limit still applies.
     */
    @Transactional
    public ChannelView reopen(AuthenticatedUser me, UUID id) {
        Channel c = channels.findById(id).orElseThrow(() -> ApiException.notFound("Channel"));
        if (role(id, me.userId()) == null) throw ApiException.notFound("Channel");
        if (!c.isDeleted()) return view(c, me.userId());
        if (c.isTakenDown()) throw ApiException.forbidden("ExiWave took this channel down. It can't be reopened.");
        if (channels.countOwned(c.getOwnerId()) >= MAX_OWNED) throw ApiException.badRequest("The owner already runs " + MAX_OWNED + " channels.");
        c.reopen(clock.instant());
        channels.save(c);
        audit.success(me.userId(), me.deviceId(), "CHANNEL_REOPENED", "channel", id.toString());
        return view(c, me.userId());
    }

    @Transactional
    public ChannelView update(AuthenticatedUser me, UUID id, UpdateChannel req) {
        Channel c = active(id);
        requireAdmin(id, me.userId());
        String newName = req.name() == null ? null : req.name().trim();
        // 3 Dec: a verified badge belongs to the name a reviewer checked — renaming removes it (ask again after).
        if (c.isVerified() && newName != null && !newName.equals(c.getName())) {
            c.unverify(clock.instant());
            audit.record(me.userId(), me.deviceId(), "CHANNEL_VERIFICATION_REMOVED_RENAME", "channel", id.toString(), "SUCCESS", null);
        }
        c.update(newName, req.description() == null ? null : req.description().trim(), clock.instant());
        return view(channels.save(c), me.userId());
    }

    @Transactional
    public void delete(AuthenticatedUser me, UUID id) {
        Channel c = active(id);
        if (!c.getOwnerId().equals(me.userId())) throw ApiException.forbidden("Only the owner can delete the channel.");
        c.delete(clock.instant());
        channels.save(c);
        audit.success(me.userId(), me.deviceId(), "CHANNEL_DELETED", "channel", id.toString());
    }

    // ------------------------------------------------------------------ following

    @Transactional
    public ChannelView follow(AuthenticatedUser me, UUID id) {
        rateLimiter.check("channel:follow:" + me.userId(), 200, Duration.ofHours(1));
        Channel c = active(id);
        if (!follows.existsById(new ChannelEntities.MemberKey(id, me.userId()))) follows.save(new ChannelEntities.Follow(id, me.userId(), clock.instant()));
        return view(c, me.userId());
    }

    @Transactional
    public void unfollow(AuthenticatedUser me, UUID id) {
        if (role(id, me.userId()) != null && "OWNER".equals(role(id, me.userId()))) throw ApiException.badRequest("The owner can't unfollow their own channel.");
        follows.deleteById(new ChannelEntities.MemberKey(id, me.userId()));
    }

    @Transactional
    public ChannelView setMuted(AuthenticatedUser me, UUID id, boolean muted) {
        Channel c = active(id);
        ChannelEntities.Follow f = follows.findById(new ChannelEntities.MemberKey(id, me.userId())).orElseThrow(() -> ApiException.notFound("Follow"));
        f.muted = muted;
        follows.save(f);
        return view(c, me.userId());
    }

    // ------------------------------------------------------------------ admins

    @Transactional
    public void addAdmin(AuthenticatedUser me, UUID id, UUID userId) {
        Channel c = active(id);
        if (!c.getOwnerId().equals(me.userId())) throw ApiException.forbidden("Only the owner can add admins.");
        if (admins.findByChannelId(id).size() >= MAX_ADMINS) throw ApiException.badRequest("A channel can have up to " + MAX_ADMINS + " admins.");
        if (userId == null || admins.existsById(new ChannelEntities.MemberKey(id, userId))) return;
        admins.save(new ChannelEntities.Admin(id, userId, "ADMIN", clock.instant()));
        if (!follows.existsById(new ChannelEntities.MemberKey(id, userId))) follows.save(new ChannelEntities.Follow(id, userId, clock.instant()));
    }

    @Transactional
    public void removeAdmin(AuthenticatedUser me, UUID id, UUID userId) {
        Channel c = active(id);
        if (!c.getOwnerId().equals(me.userId())) throw ApiException.forbidden("Only the owner can remove admins.");
        if (c.getOwnerId().equals(userId)) throw ApiException.badRequest("The owner can't be removed.");
        admins.deleteById(new ChannelEntities.MemberKey(id, userId));
    }

    // ------------------------------------------------------------------ posts

    @Transactional(readOnly = true)
    public List<PostView> posts(AuthenticatedUser me, UUID id, Instant before, int limit) {
        active(id);
        List<ChannelEntities.Post> ps = posts.page(id, before == null ? clock.instant().plusSeconds(60) : before, PageRequest.of(0, Math.min(Math.max(limit, 1), 50)));
        Map<UUID, List<ChannelEntities.Reaction>> rx = reactions.findByPostIdIn(ps.stream().map(p -> p.id).toList()).stream()
                .collect(Collectors.groupingBy(r -> r.postId));
        return ps.stream().map(p -> postView(p, rx.getOrDefault(p.id, List.of()), me.userId())).toList();
    }

    @Transactional
    public PostView post(AuthenticatedUser me, UUID id, CreatePost req) {
        if (features != null) features.require("CHANNEL_POST");
        active(id);
        requireAdmin(id, me.userId());
        rateLimiter.check("channel:post:" + id, 200, Duration.ofDays(1));
        String text = req.text() == null ? "" : req.text().trim();
        String link = req.linkUrl() == null || req.linkUrl().isBlank() ? null : req.linkUrl().trim();
        if (link != null && !link.matches("(?i)^https?://\\S+$")) throw ApiException.badRequest("Links must start with http:// or https://");
        if (text.isEmpty() && link == null) throw ApiException.badRequest("Write something to post.");
        ChannelEntities.Post p = posts.save(new ChannelEntities.Post(id, me.userId(), text, link, clock.instant()));
        notifyFollowers(active(id), p, me.userId());
        return postView(p, List.of(), me.userId());
    }

    @Transactional
    public PostView edit(AuthenticatedUser me, UUID id, UUID postId, CreatePost req) {
        requireAdmin(id, me.userId());
        ChannelEntities.Post p = livePost(id, postId);
        if (req.text() != null) p.text = req.text().trim();
        if (req.linkUrl() != null) p.linkUrl = req.linkUrl().isBlank() ? null : req.linkUrl().trim();
        p.editedAt = clock.instant();
        return postView(posts.save(p), reactions.findByPostIdIn(List.of(postId)), me.userId());
    }

    @Transactional
    public void deletePost(AuthenticatedUser me, UUID id, UUID postId) {
        requireAdmin(id, me.userId());
        ChannelEntities.Post p = livePost(id, postId);
        p.deletedAt = clock.instant();
        p.imageData = null;
        posts.save(p);
    }

    @Transactional
    public void setImage(AuthenticatedUser me, UUID id, UUID postId, String contentType, byte[] data) {
        requireAdmin(id, me.userId());
        ChannelEntities.Post p = livePost(id, postId);
        String type = contentType == null ? "" : contentType.split(";")[0].trim().toLowerCase();
        if (!IMAGE_TYPES.contains(type)) throw ApiException.badRequest("Photos must be JPEG, PNG or WebP.");
        if (data == null || data.length == 0 || data.length > MAX_IMAGE) throw ApiException.badRequest("Photos must be under 5 MB.");
        p.imageType = type;
        p.imageData = data;
        posts.save(p);
    }

    public record Image(String contentType, byte[] data) {}

    @Transactional(readOnly = true)
    public Image image(AuthenticatedUser me, UUID id, UUID postId) {
        ChannelEntities.Post p = livePost(id, postId);
        if (p.imageData == null) throw ApiException.notFound("Image");
        return new Image(p.imageType, p.imageData);
    }

    @Transactional
    public PostView react(AuthenticatedUser me, UUID id, UUID postId, String emoji) {
        rateLimiter.check("channel:react:" + me.userId(), 600, Duration.ofHours(1));
        ChannelEntities.Post p = livePost(id, postId);
        if (emoji == null || emoji.isBlank()) reactions.deleteById(key(postId, me.userId()));
        else reactions.save(new ChannelEntities.Reaction(postId, me.userId(), emoji.trim(), clock.instant()));
        return postView(p, reactions.findByPostIdIn(List.of(postId)), me.userId());
    }

    // ------------------------------------------------------------------ helpers

    private void notifyFollowers(Channel c, ChannelEntities.Post p, UUID author) {
        String preview = p.text.length() > 120 ? p.text.substring(0, 120) + "…" : p.text;
        for (ChannelEntities.Follow f : follows.findByChannelIdAndMutedFalse(c.getId())) {
            if (f.userId.equals(author)) continue;
            events.publishEvent(new DomainEvents.PushRequested(f.userId, null, "channel.post", "cpost:" + p.id + ":" + f.userId,
                    Map.of("channelId", c.getId().toString(), "postId", p.id.toString(), "channelName", c.getName(), "preview", preview), false, false));
        }
    }

    private ChannelEntities.ReactionKey key(UUID postId, UUID userId) {
        ChannelEntities.ReactionKey k = new ChannelEntities.ReactionKey();
        k.postId = postId; k.userId = userId;
        return k;
    }

    private ChannelEntities.Post livePost(UUID channelId, UUID postId) {
        active(channelId);
        ChannelEntities.Post p = posts.findById(postId).orElseThrow(() -> ApiException.notFound("Post"));
        if (!p.channelId.equals(channelId) || p.deletedAt != null) throw ApiException.notFound("Post");
        return p;
    }

    private Channel active(UUID id) {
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

    private ChannelView view(Channel c, UUID viewer) {
        Optional<ChannelEntities.Follow> f = follows.findById(new ChannelEntities.MemberKey(c.getId(), viewer));
        return new ChannelView(c.getId(), c.getName(), c.getDescription(), c.isVerified(), follows.countByChannelId(c.getId()), role(c.getId(), viewer),
                f.isPresent(), f.map(x -> x.muted).orElse(false), posts.lastPostAt(c.getId()), c.getCreatedAt(), c.getDeletedAt(),
                c.isVerified() ? c.getVerifiedOrgName() : null);
    }

    private PostView postView(ChannelEntities.Post p, List<ChannelEntities.Reaction> rx, UUID viewer) {
        Map<String, Long> counts = rx.stream().collect(Collectors.groupingBy(r -> r.emoji, TreeMap::new, Collectors.counting()));
        String mine = rx.stream().filter(r -> r.userId.equals(viewer)).map(r -> r.emoji).findFirst().orElse(null);
        boolean official = com.exiwave.official.OfficialAccount.USER_ID.equals(p.authorId) && p.mediaUrl != null && p.mediaUrl.startsWith("https://");
        return new PostView(p.id, p.channelId, p.text, p.linkUrl, p.imageType != null, counts, mine, p.createdAt, p.editedAt,
                official ? p.mediaUrl : null, official ? p.mediaType : null);
    }

    @Override public String domain() { return "channels"; }

    @Override
    public void eraseUserData(UUID userId) {
        for (ChannelEntities.Admin a : admins.findByUserId(userId)) {
            if ("OWNER".equals(a.role)) channels.findById(a.channelId).ifPresent(c -> { c.delete(clock.instant()); channels.save(c); });
        }
        admins.deleteByUserId(userId);
        follows.deleteByUserId(userId);
        reactions.deleteByUserId(userId);
    }
}
