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

    /** 23 Dec: category / discoverable (EVERYONE, CONTACTS, NOBODY) / followPolicy (EVERYONE, CONTACTS, INVITE) are optional. */
    public record CreateChannel(@NotBlank @Size(max = 100) String name, @Size(max = 500) String description,
                                @Size(max = 16) String category, @Size(max = 10) String discoverable, @Size(max = 10) String followPolicy) {
        public CreateChannel(String name, String description) { this(name, description, null, null, null); }
    }
    public record UpdatePrivacy(@Size(max = 16) String category, @Size(max = 10) String discoverable, @Size(max = 10) String followPolicy) {}
    public record BlockedChannel(UUID id, String name, String category, boolean verified, Instant blockedAt) {}
    public record UpdateChannel(@Size(max = 100) String name, @Size(max = 500) String description) {}
    /** {@code media}: a photo, file or voice message follows (30 Dec), so the words may be empty. */
    public record CreatePost(@Size(max = 4000) String text, @Size(max = 1000) String linkUrl, Boolean media, @jakarta.validation.Valid Poll poll) {
        public CreatePost(String text, String linkUrl) { this(text, linkUrl, null, null); }
        public CreatePost(String text, String linkUrl, Boolean media) { this(text, linkUrl, media, null); }
    }
    /** 30 Dec (tester row 52): POLL (one or several choices), QUIZ (one right answer, shown after you answer), QUESTION (written answers). */
    public record Poll(@jakarta.validation.constraints.Pattern(regexp = "POLL|QUIZ|QUESTION") String type, @Size(max = 300) String question,
                       @Size(max = 12) List<@Size(max = 100) String> options, boolean multi, Integer correct) {}
    /** What a follower sees: counts, their own choice; a quiz's right answer only after answering (admins always). */
    public record PollView(String type, String question, List<String> options, boolean multi, List<Long> counts, long voters,
                           List<Integer> myChoices, Integer correct, String myAnswer, long answers) {}
    public record Vote(@Size(max = 12) List<Integer> choices, @Size(max = 500) String answer) {}
    public record PollAnswer(UUID userId, String displayName, String answer, Instant answeredAt) {}
    public record InviteMembers(@jakarta.validation.constraints.NotNull @Size(min = 1, max = 50) List<UUID> userIds) {}
    private static final com.fasterxml.jackson.databind.ObjectMapper JSON = new com.fasterxml.jackson.databind.ObjectMapper();
    public record SetMuted(boolean muted) {}
    public record React(@NotBlank @Size(max = 16) String emoji) {}
    public record AddAdmin(UUID userId) {}

    /** {@code myRole}: OWNER / ADMIN / null. {@code following}/{@code muted} are about the viewer. */
    /** {@code closedAt}: set when the owner deleted the channel — only its owner/admins still see it, and can reopen it. */
    public record ChannelView(UUID id, String name, String description, boolean verified, long followers, String myRole,
                              boolean following, boolean muted, Instant lastPostAt, Instant createdAt, Instant closedAt,
                              /* 3 Dec (added last): whose verified badge this is. */
                              String verifiedOrgName,
                              /* 23 Dec: category, privacy, photo; inviteCode only for the owner and admins. */
                              String category, String discoverable, String followPolicy, String inviteCode, Instant avatarUpdatedAt,
                              /* 23 Dec (V108) */ Instant bannerUpdatedAt,
                              /* 30 Dec (rows 33, 37): the newest update's words (the list shows them), and whether I asked to follow. */
                              String lastPostText, boolean joinRequested,
                              /* 30 Dec (row 56): an admin invited me — Accept / Decline instead of Request to join. */ boolean invited) {}
    public record PostView(UUID id, UUID channelId, String text, String linkUrl, boolean hasImage, Map<String, Long> reactions,
                           String myReaction, Instant createdAt, Instant editedAt,
                           /* 11 Dec: official announcements' image/video (public link); null on every other post. */
                           String mediaUrl, String mediaType,
                           /* 30 Dec (row 36): a file or voice message (null when none). */
                           String fileName, String fileType, Integer fileSize, Integer durationMs,
                           /* 30 Dec (row 52): a Poll / Quiz / Question (null for an ordinary update). */ PollView poll) {}

    // ------------------------------------------------------------------ channels

    @Transactional
    public ChannelView create(AuthenticatedUser me, CreateChannel req) {
        if (features != null) features.require("CHANNEL_CREATE");
        rateLimiter.check("channel:create:" + me.userId(), 5, Duration.ofDays(1));
        if (channels.countOwned(me.userId()) >= MAX_OWNED) throw ApiException.badRequest("You can own up to " + MAX_OWNED + " channels.");
        Instant now = clock.instant();
        Channel nc = new Channel(req.name().trim(), req.description() == null ? "" : req.description().trim(), me.userId(), now);
        nc.setPrivacy(req.category(), req.discoverable(), req.followPolicy(), now);
        Channel c = channels.save(nc);
        admins.save(new ChannelEntities.Admin(c.getId(), me.userId(), "OWNER", now));
        follows.save(new ChannelEntities.Follow(c.getId(), me.userId(), now));
        audit.success(me.userId(), me.deviceId(), "CHANNEL_CREATED", "channel", c.getId().toString());
        return view(c, me.userId());
    }

    @Transactional(readOnly = true)
    public PageResponse<ChannelView> directory(AuthenticatedUser me, String q, int page, int size) {
        return directory(me, q, null, page, size);
    }

    /**
     * 23 Dec: Find Channels honours each channel's "who can find" (contacts = people in the owner's contacts; nobody =
     * only its admins and followers), hides channels the viewer blocked, and can narrow to one or more categories.
     */
    @Transactional(readOnly = true)
    public PageResponse<ChannelView> directory(AuthenticatedUser me, String q, String categories, int page, int size) {
        List<String> cats = categories == null || categories.isBlank() ? List.of() : Arrays.stream(categories.split(","))
                .map(s -> s.trim().toUpperCase(Locale.ROOT)).filter(Channel.CATEGORIES::contains).distinct().toList();
        var p = channels.discover(q == null ? "" : q.trim(), me.userId(), cats.isEmpty() ? List.of("-") : cats, cats.isEmpty(),
                PageRequest.of(page, Math.min(Math.max(size, 1), 50)));
        return PageResponse.from(p, c -> view(c, me.userId()));
    }

    /** Channels I follow (incl. the ones I run), newest activity first. */
    @Transactional(readOnly = true)
    public List<ChannelView> mine(AuthenticatedUser me) {
        return follows.findByUserId(me.userId()).stream()
                // 11 Dec (owner): a deleted channel is gone for everyone - owner and admins included (was: kept
                // "closed" for them with a Reopen button, which let any admin bring it back).
                .map(f -> channels.findById(f.channelId).filter(c -> !c.isDeleted()).map(c -> view(c, me.userId())).orElse(null))
                .filter(Objects::nonNull)
                .sorted(Comparator.comparing((ChannelView v) -> v.lastPostAt() == null ? v.createdAt() : v.lastPostAt()).reversed())
                .toList();
    }

    /** 23 Dec (tester row 21): channel info — who created it (name only, never a phone number) and how many admins. */
    public record ChannelInfo(ChannelView channel, UUID ownerId, String ownerName, long admins) {}

    @Transactional(readOnly = true)
    public ChannelInfo info(AuthenticatedUser me, UUID id) {
        ChannelView v = get(me, id);
        Channel c = channels.findById(id).orElseThrow(() -> ApiException.notFound("Channel"));
        String owner = jdbc.query("select display_name from app_user where id = ?", (rs, i) -> rs.getString(1), c.getOwnerId()).stream().findFirst().orElse("");
        Long n = jdbc.queryForObject("select count(*) from channel_admin where channel_id = ?", Long.class, id);
        return new ChannelInfo(v, c.getOwnerId(), owner, n == null ? 0 : n);
    }

    @Transactional(readOnly = true)
    public ChannelView get(AuthenticatedUser me, UUID id) {
        Channel c = channels.findById(id).orElseThrow(() -> ApiException.notFound("Channel"));
        // 11 Dec: deleted = gone, for everyone (owner and admins too).
        if (c.isDeleted()) throw ApiException.notFound("Channel");
        // 23 Dec: a blocked channel stays hidden, links included, until it's unblocked.
        if (blocked(me.userId(), id)) throw ApiException.notFound("Channel");
        return view(c, me.userId());
    }

    /**
     * 11 Dec (owner): deleting a channel is final - nobody can reopen it, not the owner and not an admin (the
     * 2 Dec "closed, can reopen" behaviour let any admin revive a channel the owner had deleted). Kept only so
     * older apps that still show a Reopen button get a clear answer. A channel ExiWave took down can only be
     * restored by ExiWave (Admin Console).
     */
    @Transactional(readOnly = true)
    public ChannelView reopen(AuthenticatedUser me, UUID id) {
        Channel c = channels.findById(id).orElseThrow(() -> ApiException.notFound("Channel"));
        if (c.isTakenDown()) throw ApiException.forbidden("ExiWave took this channel down. It can't be reopened.");
        if (c.isDeleted() || role(id, me.userId()) == null) throw ApiException.notFound("Channel");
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
    public ChannelView follow(AuthenticatedUser me, UUID id) { return follow(me, id, null); }

    /** 23 Dec: follow rules — CONTACTS: the owner has me in contacts; INVITE: the right invite code. Blocked: refused. */
    @Transactional
    public ChannelView follow(AuthenticatedUser me, UUID id, String code) {
        rateLimiter.check("channel:follow:" + me.userId(), 200, Duration.ofHours(1));
        Channel c = active(id);
        if (blocked(me.userId(), id)) throw ApiException.forbidden("You blocked this channel. Unblock it in Channels settings to follow it.");
        boolean already = follows.existsById(new ChannelEntities.MemberKey(id, me.userId()));
        boolean wasInvited = !already && invited(id, me.userId());
        if (!already && !wasInvited && role(id, me.userId()) == null) {
            if ("CONTACTS".equals(c.getFollowPolicy()) && !jdbcBool("select exists(select 1 from contact where owner_id = ? and contact_user_id = ?)", c.getOwnerId(), me.userId()))
                throw ApiException.forbidden("Only people in the owner's contacts can follow this channel.");
            if ("INVITE".equals(c.getFollowPolicy()) && (code == null || c.getInviteCode() == null
                    || !java.security.MessageDigest.isEqual(code.getBytes(java.nio.charset.StandardCharsets.UTF_8), c.getInviteCode().getBytes(java.nio.charset.StandardCharsets.UTF_8))))
                throw ApiException.forbidden("This channel is invite only. Ask an admin for the invite link.");
        }
        if (!follows.existsById(new ChannelEntities.MemberKey(id, me.userId()))) follows.save(new ChannelEntities.Follow(id, me.userId(), clock.instant()));
        if (jdbc != null) jdbc.update("delete from channel_join_request where channel_id = ? and user_id = ?", id, me.userId());
        if (jdbc != null) jdbc.update("delete from channel_member_invite where channel_id = ? and user_id = ?", id, me.userId());
        return view(c, me.userId());
    }

    // ------------------------------------------------------------------ 30 Dec (tester row 56): inviting people to follow

    /** An admin invites people; each sees Accept / Decline on the channel (any follow policy). Returns how many were invited. */
    @Transactional
    public int inviteMembers(AuthenticatedUser me, UUID id, List<UUID> userIds) {
        active(id);
        requireAdmin(id, me.userId());
        rateLimiter.check("channel:invite:" + me.userId(), 300, Duration.ofDays(1));
        int n = 0;
        for (UUID u : new java.util.LinkedHashSet<>(userIds)) {
            if (u == null || u.equals(me.userId()) || follows.existsById(new ChannelEntities.MemberKey(id, u)) || role(id, u) != null) continue;
            if (!jdbcBool("select exists(select 1 from app_user where id = ?)", u)) continue;
            n += jdbc.update("insert into channel_member_invite(channel_id, user_id, inviter_id, invited_at) values (?,?,?,?) on conflict do nothing",
                    id, u, me.userId(), java.sql.Timestamp.from(clock.instant()));
        }
        return n;
    }

    @Transactional
    public ChannelView acceptInvite(AuthenticatedUser me, UUID id) {
        if (!invited(id, me.userId()) && !follows.existsById(new ChannelEntities.MemberKey(id, me.userId()))) throw ApiException.invalidState("This invitation is no longer valid.");
        return follow(me, id, null);
    }

    @Transactional
    public ChannelView declineInvite(AuthenticatedUser me, UUID id) {
        Channel c = active(id);
        jdbc.update("delete from channel_member_invite where channel_id = ? and user_id = ?", id, me.userId());
        return view(c, me.userId());
    }

    // ------------------------------------------------------------------ 30 Dec (tester row 52): polls, quizzes, questions

    private record PollDef(String type, String question, List<String> options, boolean multi, Integer correct) {}

    private static String pollJson(Poll poll) {
        if (poll == null) return null;
        String type = poll.type() == null ? "POLL" : poll.type();
        String q = poll.question() == null ? "" : poll.question().trim();
        if (q.isEmpty()) throw ApiException.badRequest("Write the question.");
        List<String> opts = new ArrayList<>();
        if (!"QUESTION".equals(type)) {
            for (String o : poll.options() == null ? List.<String>of() : poll.options()) { String t = o == null ? "" : o.trim(); if (!t.isEmpty()) opts.add(t); }
            if (opts.size() < 2) throw ApiException.badRequest("Add at least two options.");
            if (new java.util.HashSet<>(opts.stream().map(String::toLowerCase).toList()).size() != opts.size()) throw ApiException.badRequest("Each option must be different.");
            if ("QUIZ".equals(type) && (poll.correct() == null || poll.correct() < 0 || poll.correct() >= opts.size())) throw ApiException.badRequest("Choose the right answer.");
        }
        try {
            return JSON.writeValueAsString(new PollDef(type, q, opts, "POLL".equals(type) && poll.multi(), "QUIZ".equals(type) ? poll.correct() : null));
        } catch (com.fasterxml.jackson.core.JsonProcessingException e) { throw new IllegalStateException(e); }
    }

    private static PollDef pollDef(String json) {
        if (json == null || json.isBlank()) return null;
        try { return JSON.readValue(json, PollDef.class); } catch (Exception e) { return null; }
    }

    private PollView pollView(ChannelEntities.Post p, UUID viewer) {
        PollDef d = pollDef(p.pollJson);
        if (d == null) return null;
        List<Long> counts = new ArrayList<>();
        for (int i = 0; i < d.options().size(); i++) counts.add(0L);
        long voters = 0, answers = 0;
        List<Integer> mine = new ArrayList<>();
        String myAnswer = null;
        if (jdbc != null) {
            if ("QUESTION".equals(d.type())) {
                answers = Objects.requireNonNullElse(jdbc.queryForObject("select count(*) from channel_poll_vote where post_id = ?", Long.class, p.id), 0L);
                List<String> a = jdbc.queryForList("select answer from channel_poll_vote where post_id = ? and user_id = ?", String.class, p.id, viewer);
                myAnswer = a.isEmpty() ? null : a.get(0);
            } else {
                for (var row : jdbc.queryForList("select choice, count(*) n from channel_poll_vote where post_id = ? group by choice", p.id)) {
                    int c = ((Number) row.get("choice")).intValue();
                    if (c >= 0 && c < counts.size()) counts.set(c, ((Number) row.get("n")).longValue());
                }
                voters = Objects.requireNonNullElse(jdbc.queryForObject("select count(distinct user_id) from channel_poll_vote where post_id = ?", Long.class, p.id), 0L);
                mine.addAll(jdbc.queryForList("select choice from channel_poll_vote where post_id = ? and user_id = ? order by choice", Integer.class, p.id, viewer));
            }
        }
        boolean admin = role(p.channelId, viewer) != null;
        Integer correct = "QUIZ".equals(d.type()) && (admin || !mine.isEmpty()) ? d.correct() : null;
        return new PollView(d.type(), d.question(), d.options(), d.multi(), counts, voters, mine, correct, myAnswer, answers);
    }

    /** Vote in a poll / quiz (a quiz can be answered once), or write (or change) an answer to a question. */
    @Transactional
    public PostView vote(AuthenticatedUser me, UUID id, UUID postId, Vote req) {
        active(id);
        if (!follows.existsById(new ChannelEntities.MemberKey(id, me.userId())) && role(id, me.userId()) == null) throw ApiException.forbidden("Follow the channel to answer.");
        rateLimiter.check("channel:vote:" + me.userId(), 600, Duration.ofHours(1));
        ChannelEntities.Post p = livePost(id, postId);
        PollDef d = pollDef(p.pollJson);
        if (d == null) throw ApiException.badRequest("This update isn't a poll.");
        java.sql.Timestamp now = java.sql.Timestamp.from(clock.instant());
        if ("QUESTION".equals(d.type())) {
            String a = req.answer() == null ? "" : req.answer().trim();
            if (a.isEmpty()) throw ApiException.badRequest("Write your answer.");
            jdbc.update("delete from channel_poll_vote where post_id = ? and user_id = ?", postId, me.userId());
            jdbc.update("insert into channel_poll_vote(post_id, user_id, choice, answer, voted_at) values (?,?,0,?,?)", postId, me.userId(), a.length() > 500 ? a.substring(0, 500) : a, now);
        } else {
            List<Integer> ch = req.choices() == null ? List.of() : req.choices().stream().filter(Objects::nonNull).distinct().toList();
            if (ch.stream().anyMatch(c -> c < 0 || c >= d.options().size())) throw ApiException.badRequest("Unknown option.");
            if (!d.multi() && ch.size() > 1) throw ApiException.badRequest("Choose one option.");
            boolean answered = jdbcBool("select exists(select 1 from channel_poll_vote where post_id = ? and user_id = ?)", postId, me.userId());
            if ("QUIZ".equals(d.type())) {
                if (answered) throw ApiException.invalidState("You already answered this quiz.");
                if (ch.size() != 1) throw ApiException.badRequest("Choose one answer.");
            }
            jdbc.update("delete from channel_poll_vote where post_id = ? and user_id = ?", postId, me.userId()); // empty = take my vote back
            for (int c : ch) jdbc.update("insert into channel_poll_vote(post_id, user_id, choice, voted_at) values (?,?,?,?)", postId, me.userId(), c, now);
        }
        return postView(p, reactions.findByPostIdIn(List.of(postId)), me.userId());
    }

    /** A question's answers, for the channel's admins. */
    @Transactional(readOnly = true)
    public List<PollAnswer> answers(AuthenticatedUser me, UUID id, UUID postId) {
        requireAdmin(id, me.userId());
        livePost(id, postId);
        return jdbc.query("select v.user_id, coalesce(nullif(u.display_name, ''), u.username, 'ExiWave user'), v.answer, v.voted_at from channel_poll_vote v "
                        + "left join app_user u on u.id = v.user_id where v.post_id = ? and v.answer is not null order by v.voted_at desc limit 500",
                (rs, i) -> new PollAnswer(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getTimestamp(4).toInstant()), postId);
    }

    // ------------------------------------------------------------------ 30 Dec (tester row 33): asking to follow a private channel

    public record JoinRequestView(UUID userId, String displayName, Instant avatarUpdatedAt, Instant requestedAt) {}

    /** Ask to follow a channel I can't follow directly (invite only, or contacts only). Its owner and admins are told. */
    @Transactional
    public ChannelView requestToJoin(AuthenticatedUser me, UUID id) {
        rateLimiter.check("channel:join-request:" + me.userId(), 30, Duration.ofHours(1));
        Channel c = active(id);
        if (blocked(me.userId(), id)) throw ApiException.forbidden("You blocked this channel. Unblock it in Channels settings first.");
        if (role(id, me.userId()) != null || follows.existsById(new ChannelEntities.MemberKey(id, me.userId()))) return view(c, me.userId());
        if ("EVERYONE".equals(c.getFollowPolicy())) throw ApiException.badRequest("Anyone can follow this channel. Tap Follow.");
        int added = jdbc.update("insert into channel_join_request(channel_id, user_id, requested_at) values (?,?,?) on conflict do nothing",
                id, me.userId(), java.sql.Timestamp.from(clock.instant()));
        if (added > 0) {
            String name = jdbc.query("select display_name from app_user where id = ?", (rs, i) -> rs.getString(1), me.userId()).stream().findFirst().orElse("");
            Map<String, String> data = Map.of("channelId", id.toString(), "channelName", c.getName(), "userId", me.userId().toString(), "name", name == null ? "" : name);
            for (ChannelEntities.Admin a : admins.findByChannelId(id)) {
                events.publishEvent(new DomainEvents.PushRequested(a.userId, null, "channel.join-request", "chjr:" + id + ":" + me.userId(), data, false, false));
            }
            audit.success(me.userId(), me.deviceId(), "CHANNEL_JOIN_REQUESTED", "channel", id.toString());
        }
        return view(c, me.userId());
    }

    @Transactional
    public ChannelView cancelJoinRequest(AuthenticatedUser me, UUID id) {
        Channel c = active(id);
        jdbc.update("delete from channel_join_request where channel_id = ? and user_id = ?", id, me.userId());
        return view(c, me.userId());
    }

    @Transactional(readOnly = true)
    public List<JoinRequestView> joinRequests(AuthenticatedUser me, UUID id) {
        active(id);
        requireAdmin(id, me.userId());
        return jdbc.query("select r.user_id, u.display_name, u.avatar_updated_at, r.requested_at from channel_join_request r join app_user u on u.id = r.user_id "
                        + "where r.channel_id = ? order by r.requested_at limit 200",
                (rs, i) -> new JoinRequestView(rs.getObject(1, UUID.class), rs.getString(2),
                        rs.getTimestamp(3) == null ? null : rs.getTimestamp(3).toInstant(), rs.getTimestamp(4).toInstant()), id);
    }

    /** An admin lets them in: they now follow the channel, and are told. */
    @Transactional
    public void approveJoin(AuthenticatedUser me, UUID id, UUID userId) {
        Channel c = active(id);
        requireAdmin(id, me.userId());
        if (jdbc.update("delete from channel_join_request where channel_id = ? and user_id = ?", id, userId) == 0) throw ApiException.notFound("Request");
        if (!follows.existsById(new ChannelEntities.MemberKey(id, userId))) follows.save(new ChannelEntities.Follow(id, userId, clock.instant()));
        events.publishEvent(new DomainEvents.PushRequested(userId, null, "channel.join-approved", "chja:" + id + ":" + userId,
                Map.of("channelId", id.toString(), "channelName", c.getName()), false, false));
        audit.success(me.userId(), me.deviceId(), "CHANNEL_JOIN_APPROVED", "channel", id.toString());
    }

    @Transactional
    public void declineJoin(AuthenticatedUser me, UUID id, UUID userId) {
        active(id);
        requireAdmin(id, me.userId());
        jdbc.update("delete from channel_join_request where channel_id = ? and user_id = ?", id, userId);
    }

    // ------------------------------------------------------------------ 30 Dec (tester row 36): a file or voice message on an update

    static final long MAX_FILE = 16L * 1024 * 1024;
    static final Set<String> FILE_TYPES = Set.of("application/pdf", "text/plain", "text/csv", "application/zip", "application/msword",
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "application/vnd.ms-excel",
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "application/vnd.ms-powerpoint",
            "application/vnd.openxmlformats-officedocument.presentationml.presentation",
            "audio/webm", "audio/ogg", "audio/mpeg", "audio/mp4", "audio/aac", "audio/x-m4a", "audio/wav",
            /* 30 Dec (tester row 52): Photos & Videos — short videos up to 16 MB. */ "video/mp4", "video/webm", "video/quicktime");

    @Transactional
    public PostView setFile(AuthenticatedUser me, UUID id, UUID postId, String contentType, String fileName, Integer durationMs, byte[] data) {
        requireAdmin(id, me.userId());
        ChannelEntities.Post p = livePost(id, postId);
        String type = contentType == null ? "" : contentType.split(";")[0].trim().toLowerCase(Locale.ROOT);
        if (!FILE_TYPES.contains(type)) throw ApiException.badRequest("This kind of file can't be shared in a channel.");
        if (data == null || data.length == 0 || data.length > MAX_FILE) throw ApiException.badRequest("Files must be under 16 MB.");
        String name = fileName == null || fileName.isBlank() ? (type.startsWith("audio/") ? "Voice message" : "file") : fileName.replaceAll("[\\\\/\\r\\n\\t\\x00]", "_").trim();
        p.fileName = name.length() > 200 ? name.substring(0, 200) : name;
        p.fileType = type;
        p.fileSize = data.length;
        p.durationMs = durationMs == null || durationMs < 0 ? null : Math.min(durationMs, 60 * 60 * 1000);
        p.fileData = data;
        posts.save(p);
        return postView(p, reactions.findByPostIdIn(List.of(postId)), me.userId());
    }

    public record FileData(String contentType, String fileName, byte[] data) {}

    @Transactional(readOnly = true)
    public FileData file(AuthenticatedUser me, UUID id, UUID postId) {
        ChannelEntities.Post p = livePost(id, postId);
        if (p.fileData == null) throw ApiException.notFound("File");
        return new FileData(p.fileType, p.fileName, p.fileData);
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
        // 30 Dec (tester row 35): the owner AND the channel's admins can make a follower an admin.
        if (role(id, me.userId()) == null) throw ApiException.forbidden("Only channel admins can add admins.");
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
        String poll = pollJson(req.poll());
        if (poll != null && text.isEmpty()) text = req.poll().question().trim();
        if (text.isEmpty() && link == null && !Boolean.TRUE.equals(req.media())) throw ApiException.badRequest("Write something to post.");
        ChannelEntities.Post draft = new ChannelEntities.Post(id, me.userId(), text, link, clock.instant());
        draft.pollJson = poll;
        ChannelEntities.Post p = posts.save(draft);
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

    // ------------------------------------------------------------------ 23 Dec: privacy, photo, blocks

    @org.springframework.beans.factory.annotation.Autowired private org.springframework.jdbc.core.JdbcTemplate jdbc;
    static final long MAX_AVATAR = 1024 * 1024;

    private boolean jdbcBool(String sql, Object... args) { return Boolean.TRUE.equals(jdbc.queryForObject(sql, Boolean.class, args)); }
    private boolean blocked(UUID user, UUID channel) { return jdbcBool("select exists(select 1 from channel_block where user_id = ? and channel_id = ?)", user, channel); }

    @Transactional
    public ChannelView updatePrivacy(AuthenticatedUser me, UUID id, UpdatePrivacy req) {
        Channel c = active(id);
        requireAdmin(id, me.userId());
        c.setPrivacy(req.category(), req.discoverable(), req.followPolicy(), clock.instant());
        audit.success(me.userId(), me.deviceId(), "CHANNEL_PRIVACY_CHANGED", "channel", id.toString());
        return view(channels.save(c), me.userId());
    }

    /** A new invite code: links with the old one stop working. */
    @Transactional
    public ChannelView newInviteCode(AuthenticatedUser me, UUID id) {
        Channel c = active(id);
        requireAdmin(id, me.userId());
        c.newInviteCode();
        return view(channels.save(c), me.userId());
    }

    @Transactional
    public Instant setAvatar(AuthenticatedUser me, UUID id, String contentType, byte[] data) {
        Channel c = active(id);
        requireAdmin(id, me.userId());
        String type = contentType == null ? "" : contentType.split(";")[0].trim().toLowerCase(Locale.ROOT);
        if (!IMAGE_TYPES.contains(type)) throw ApiException.badRequest("Channel photos must be JPEG, PNG or WebP.");
        if (data == null || data.length == 0) throw ApiException.badRequest("The photo is empty.");
        if (data.length > MAX_AVATAR) throw ApiException.badRequest("Channel photos must be under 1 MB.");
        Instant now = clock.instant();
        jdbc.update("insert into channel_avatar(channel_id, content_type, data, updated_at) values (?,?,?,?) "
                + "on conflict (channel_id) do update set content_type = excluded.content_type, data = excluded.data, updated_at = excluded.updated_at",
                id, type, data, java.sql.Timestamp.from(now));
        c.markAvatar(now);
        channels.save(c);
        return now;
    }

    @Transactional
    public void deleteAvatar(AuthenticatedUser me, UUID id) {
        Channel c = active(id);
        requireAdmin(id, me.userId());
        jdbc.update("delete from channel_avatar where channel_id = ?", id);
        c.clearAvatar(clock.instant());
        channels.save(c);
    }

    public record Avatar(String contentType, byte[] data) {}

    // ---- 23 Dec (V108): banner — same rules as the photo, up to 2 MB (it's wide).
    static final long MAX_BANNER = 2L * 1024 * 1024;

    @Transactional
    public Instant setBanner(AuthenticatedUser me, UUID id, String contentType, byte[] data) {
        Channel c = active(id);
        requireAdmin(id, me.userId());
        String type = contentType == null ? "" : contentType.split(";")[0].trim().toLowerCase(Locale.ROOT);
        if (!IMAGE_TYPES.contains(type)) throw ApiException.badRequest("Channel banners must be JPEG, PNG or WebP.");
        if (data == null || data.length == 0) throw ApiException.badRequest("The banner is empty.");
        if (data.length > MAX_BANNER) throw ApiException.badRequest("Channel banners must be under 2 MB.");
        Instant now = clock.instant();
        jdbc.update("insert into channel_banner(channel_id, content_type, data, updated_at) values (?,?,?,?) "
                + "on conflict (channel_id) do update set content_type = excluded.content_type, data = excluded.data, updated_at = excluded.updated_at",
                id, type, data, java.sql.Timestamp.from(now));
        c.markBanner(now);
        channels.save(c);
        return now;
    }

    @Transactional(readOnly = true)
    public Avatar banner(AuthenticatedUser me, UUID id) {
        active(id);
        List<Avatar> rows = jdbc.query("select content_type, data from channel_banner where channel_id = ?", (rs, i) -> new Avatar(rs.getString(1), rs.getBytes(2)), id);
        if (rows.isEmpty()) throw ApiException.notFound("Channel banner");
        return rows.get(0);
    }

    /** 23 Dec (tester row 27): Channel Info → Media, Links & Files — photos and links shared in posts. */
    public record SharedLink(UUID postId, String url, String text, Instant createdAt) {}
    public record SharedMedia(UUID postId, String mediaUrl, String mediaType, Instant createdAt) {}
    public record Shared(List<SharedMedia> media, List<SharedLink> links, int files) {}
    static final java.util.regex.Pattern URL = java.util.regex.Pattern.compile("https?://[^\\s<>\"']{3,500}");

    @Transactional(readOnly = true)
    public Shared shared(AuthenticatedUser me, UUID id) {
        active(id);
        if (blocked(me.userId(), id)) throw ApiException.notFound("Channel");
        List<SharedMedia> media = jdbc.query("select id, media_url, media_type, created_at from channel_post where channel_id = ? and deleted_at is null "
                        + "and (image_type is not null or media_url is not null) order by created_at desc limit 300",
                (rs, i) -> new SharedMedia(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getTimestamp(4).toInstant()), id);
        List<SharedLink> links = new ArrayList<>();
        jdbc.query("select id, text, link_url, created_at from channel_post where channel_id = ? and deleted_at is null "
                + "and (link_url is not null or text like '%http%') order by created_at desc limit 300", rs -> {
            UUID pid = rs.getObject(1, UUID.class); String text = rs.getString(2); String link = rs.getString(3); Instant at = rs.getTimestamp(4).toInstant();
            Set<String> seen = new LinkedHashSet<>();
            if (link != null) seen.add(link);
            if (text != null) { var m = URL.matcher(text); while (m.find()) seen.add(m.group()); }
            String preview = text == null ? "" : text.length() > 140 ? text.substring(0, 140) + "…" : text;
            for (String u : seen) links.add(new SharedLink(pid, u, preview, at));
        }, id);
        return new Shared(media, links, 0);
    }

    @Transactional(readOnly = true)
    public Avatar avatar(AuthenticatedUser me, UUID id) {
        active(id);
        List<Avatar> rows = jdbc.query("select content_type, data from channel_avatar where channel_id = ?", (rs, i) -> new Avatar(rs.getString(1), rs.getBytes(2)), id);
        if (rows.isEmpty()) throw ApiException.notFound("Channel photo");
        return rows.get(0);
    }

    /** Block: unfollow and never show it again (Find, search, links) until unblocked. Its own admins can't block it. */
    @Transactional
    public void block(AuthenticatedUser me, UUID id) {
        Channel c = channels.findById(id).orElseThrow(() -> ApiException.notFound("Channel"));
        if (role(c.getId(), me.userId()) != null) throw ApiException.badRequest("You run this channel, so you can't block it.");
        follows.deleteById(new ChannelEntities.MemberKey(id, me.userId()));
        jdbc.update("insert into channel_block(user_id, channel_id, created_at) values (?,?,?) on conflict do nothing", me.userId(), id, java.sql.Timestamp.from(clock.instant()));
        audit.success(me.userId(), me.deviceId(), "CHANNEL_BLOCKED", "channel", id.toString());
    }

    @Transactional
    public void unblock(AuthenticatedUser me, UUID id) {
        jdbc.update("delete from channel_block where user_id = ? and channel_id = ?", me.userId(), id);
    }

    @Transactional(readOnly = true)
    public List<BlockedChannel> blockedChannels(AuthenticatedUser me) {
        return jdbc.query("select c.id, c.name, c.category, c.verified, b.created_at from channel_block b join channel c on c.id = b.channel_id "
                        + "where b.user_id = ? order by b.created_at desc",
                (rs, i) -> new BlockedChannel(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getBoolean(4), rs.getTimestamp(5).toInstant()), me.userId());
    }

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
        String myRole = role(c.getId(), viewer);
        return new ChannelView(c.getId(), c.getName(), c.getDescription(), c.isVerified(), follows.countByChannelId(c.getId()), myRole,
                f.isPresent(), f.map(x -> x.muted).orElse(false), posts.lastPostAt(c.getId()), c.getCreatedAt(), c.getDeletedAt(),
                c.isVerified() ? c.getVerifiedOrgName() : null,
                c.getCategory(), c.getDiscoverable(), c.getFollowPolicy(), myRole != null ? c.getInviteCode() : null, c.getAvatarUpdatedAt(),
                c.getBannerUpdatedAt(), lastPostText(c.getId()), myRole == null && f.isEmpty() && joinRequested(c.getId(), viewer),
                myRole == null && f.isEmpty() && invited(c.getId(), viewer));
    }

    private String lastPostText(UUID channelId) {
        if (jdbc == null) return null;
        List<String> t = jdbc.query("select coalesce(nullif(text, ''), case when file_type like 'audio/%' then '🎤 Voice message' when file_name is not null then '📄 ' || file_name "
                + "when image_type is not null or media_url is not null then '📷 Photo' else link_url end) from channel_post "
                + "where channel_id = ? and deleted_at is null order by created_at desc limit 1", (rs, i) -> rs.getString(1), channelId);
        return t.isEmpty() || t.get(0) == null ? null : t.get(0).length() > 160 ? t.get(0).substring(0, 160) : t.get(0);
    }

    private boolean invited(UUID channelId, UUID userId) {
        return jdbc != null && jdbcBool("select exists(select 1 from channel_member_invite where channel_id = ? and user_id = ?)", channelId, userId);
    }

    private boolean joinRequested(UUID channelId, UUID userId) {
        return jdbc != null && jdbcBool("select exists(select 1 from channel_join_request where channel_id = ? and user_id = ?)", channelId, userId);
    }

    private PostView postView(ChannelEntities.Post p, List<ChannelEntities.Reaction> rx, UUID viewer) {
        Map<String, Long> counts = rx.stream().collect(Collectors.groupingBy(r -> r.emoji, TreeMap::new, Collectors.counting()));
        String mine = rx.stream().filter(r -> r.userId.equals(viewer)).map(r -> r.emoji).findFirst().orElse(null);
        boolean official = com.exiwave.official.OfficialAccount.USER_ID.equals(p.authorId) && p.mediaUrl != null && p.mediaUrl.startsWith("https://");
        return new PostView(p.id, p.channelId, p.text, p.linkUrl, p.imageType != null, counts, mine, p.createdAt, p.editedAt,
                official ? p.mediaUrl : null, official ? p.mediaType : null, p.fileName, p.fileType, p.fileSize, p.durationMs, pollView(p, viewer));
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
        if (jdbc != null) jdbc.update("delete from channel_block where user_id = ?", userId);
        if (jdbc != null) jdbc.update("delete from channel_join_request where user_id = ?", userId);
    }
}
