package com.exiwave.appadmin;

import com.exiwave.common.audit.AuditService;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.common.events.DomainEvents;
import com.exiwave.connect.access.ConnectAccess;
import com.exiwave.messaging.kafka.KafkaAdminStatsService;
import com.exiwave.games.GameType;
import com.exiwave.groups.GroupService;
import com.exiwave.official.OfficialAccount;
import com.exiwave.sip.SipAdminService;
import com.exiwave.status.StatusService;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.sql.Date;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

/**
 * Admin Console → ExiWave App (4 Dec): people, groups, communities, channels, status, games, analytics and
 * feature switches for the messaging app. Chats and status are end-to-end encrypted, so admins see names,
 * sizes, dates and counts — never what people wrote. Channel posts are public, so those are shown.
 * Reading: any platform role. Looking at one person or one group's members: a reason, audited.
 * Changes: a reason, audited. Feature switches: super admin.
 */
@Service
public class AppAdminService {
    private final JdbcTemplate jdbc;
    private final ConnectAccess access;
    private final AuditService audit;
    private final FeatureSwitches features;
    private final GroupService groups;
    private final StatusService statuses;
    private final UsageStats usage;
    private final Clock clock;
    private final ApplicationEventPublisher events;
    // Kafka can be disabled (default), in which case no KafkaAdminStatsService bean exists at all - an
    // ObjectProvider always injects cleanly either way, and getIfAvailable() is null when it's off.
    private final ObjectProvider<KafkaAdminStatsService> kafkaStats;
    private final com.exiwave.official.OfficialMediaStore media;

    public AppAdminService(JdbcTemplate jdbc, ConnectAccess access, AuditService audit, FeatureSwitches features, GroupService groups,
                           StatusService statuses, UsageStats usage, Clock clock, ApplicationEventPublisher events,
                           ObjectProvider<KafkaAdminStatsService> kafkaStats, com.exiwave.official.OfficialMediaStore media) {
        this.jdbc = jdbc;
        this.access = access;
        this.audit = audit;
        this.features = features;
        this.groups = groups;
        this.statuses = statuses;
        this.usage = usage;
        this.clock = clock;
        this.events = events;
        this.kafkaStats = kafkaStats;
        this.media = media;
    }

    static String reason(String r) { return SipAdminService.reason(r); }
    static int clampPage(int p) { return Math.max(0, Math.min(p, 10_000)); }
    static String like(String q) { return q == null || q.isBlank() ? null : "%" + q.trim().toLowerCase(Locale.ROOT).replace("%", "").replace("_", "\\_") + "%"; }

    // ── analytics ────────────────────────────────────────────────────────────────────────────────────────
    public static final List<String> SERIES = List.of("active_users", "sign_ups", "messages_direct", "messages_group", "calls", "calls_connected",
            "groups_created", "status_posts", "channel_posts", "games_finished", "sign_ins");

    public record Overview(Map<String, Long> totals, List<String> days, Map<String, List<Long>> series, List<Map<String, Object>> appVersions,
                           List<Map<String, Object>> platforms) {}

    @Transactional
    public Overview overview(AuthenticatedUser me, int daysParam) {
        access.requirePlatform(me);
        int days = Math.max(7, Math.min(daysParam, 180));
        LocalDate today = LocalDate.now(clock.withZone(UsageStats.ZONE));
        LocalDate from = today.minusDays(days - 1);
        Instant now = clock.instant();
        Map<String, Long> totals = new LinkedHashMap<>();
        totals.put("people", n("select count(*) from app_user where state <> 'DELETED'"));
        totals.put("active7d", n("select count(distinct user_id) from device where revoked_at is null and last_seen_at > ?", ts(now.minus(Duration.ofDays(7)))));
        totals.put("active30d", n("select count(distinct user_id) from device where revoked_at is null and last_seen_at > ?", ts(now.minus(Duration.ofDays(30)))));
        totals.put("groups", n("select count(*) from group_chat where deleted_at is null"));
        totals.put("communities", n("select count(*) from circle where deleted_at is null"));
        totals.put("channels", n("select count(*) from channel where deleted_at is null"));
        totals.put("liveStatus", n("select count(*) from status_post where deleted_at is null and expires_at > ?", ts(now)));
        totals.put("gamesPlaying", n("select (select count(*) from game_challenge where state = 'ACCEPTED') + (select count(*) from game_room where state = 'PLAYING')"));
        totals.put("suspended", n("select count(*) from app_user where state = 'SUSPENDED'"));
        totals.put("gameBans", n("select count(*) from game_ban where until is null or until > ?", ts(now)));
        // Today's numbers straight from the tables so the dashboard is current, the rest from the daily rows.
        usage.flush();
        usage.snapshot(today);
        List<String> labels = new ArrayList<>();
        Map<String, Map<String, Long>> byDay = new LinkedHashMap<>();
        for (LocalDate d = from; !d.isAfter(today); d = d.plusDays(1)) { labels.add(d.toString()); byDay.put(d.toString(), new LinkedHashMap<>()); }
        jdbc.query("select day, key, value from app_daily_stat where day >= ? and day <= ?", rs -> {
            Map<String, Long> m = byDay.get(rs.getDate(1).toLocalDate().toString());
            if (m != null) m.put(rs.getString(2), rs.getLong(3));
        }, Date.valueOf(from), Date.valueOf(today));
        Map<String, List<Long>> series = new LinkedHashMap<>();
        for (String k : SERIES) series.put(k, labels.stream().map(d -> byDay.get(d).getOrDefault(k, 0L)).toList());
        List<Map<String, Object>> versions = jdbc.queryForList("""
                select platform, coalesce(app_version, 'unknown') as version, count(distinct user_id) as people from device
                 where revoked_at is null and last_seen_at > ? group by platform, coalesce(app_version, 'unknown') order by people desc limit 40""",
                ts(now.minus(Duration.ofDays(30))));
        List<Map<String, Object>> platforms = jdbc.queryForList("""
                select platform, count(distinct user_id) as people from device where revoked_at is null and last_seen_at > ? group by platform order by people desc""",
                ts(now.minus(Duration.ofDays(30))));
        return new Overview(totals, labels, series, versions, platforms);
    }

    // ── people ───────────────────────────────────────────────────────────────────────────────────────────
    public record PersonApp(UUID userId, String displayName, String username, String state, Instant joinedAt, String trustId, String classification,
                            List<Map<String, Object>> devices, List<Map<String, Object>> groups, List<Map<String, Object>> communities,
                            List<Map<String, Object>> channels, List<Map<String, Object>> games, Map<String, Object> gameBan,
                            Map<String, Long> activity, List<Map<String, Object>> reportsAgainst) {}

    /** One person's use of the app (no phone number, no content). Reason required, audited. */
    @Transactional
    public PersonApp person(AuthenticatedUser me, UUID userId, String reasonText) {
        access.requirePlatform(me);
        String why = reason(reasonText);
        List<Map<String, Object>> u = jdbc.queryForList("select display_name, username, state, created_at from app_user where id = ?", userId);
        if (u.isEmpty()) throw ApiException.notFound("User");
        audit.record(me.userId(), me.deviceId(), "APP_ADMIN_PERSON_VIEWED", "user", userId.toString(), "SUCCESS", why);
        Map<String, Object> t = jdbc.query("select trust_id, classification from exi_trust_identity where user_id = ?",
                rs -> rs.next() ? Map.<String, Object>of("id", rs.getString(1), "c", rs.getString(2)) : Map.<String, Object>of(), userId);
        Instant now = clock.instant();
        Map<String, Long> activity = new LinkedHashMap<>();
        activity.put("callsLast30d", n("select count(*) from call_session where (caller_id = ? or callee_id = ?) and created_at > ?", userId, userId, ts(now.minus(Duration.ofDays(30)))));
        activity.put("statusLive", n("select count(*) from status_post where author_id = ? and deleted_at is null and expires_at > ?", userId, ts(now)));
        activity.put("contacts", n("select count(*) from contact where owner_id = ?", userId));
        activity.put("blockedBy", n("select count(*) from user_block where blocked_id = ?", userId));
        activity.put("forwardsLast30d", n("select count(*) from forward_event where forwarder_user_id = ? and created_at > ?", userId, ts(now.minus(Duration.ofDays(30)))));
        Map<String, Object> ban = jdbc.query("select until, reason, created_at from game_ban where user_id = ? and (until is null or until > ?)",
                rs -> rs.next() ? mapOf("until", rs.getTimestamp(1) == null ? null : rs.getTimestamp(1).toInstant(), "reason", rs.getString(2), "since", rs.getTimestamp(3).toInstant()) : null,
                userId, ts(now));
        return new PersonApp(userId, (String) u.get(0).get("display_name"), (String) u.get(0).get("username"), (String) u.get(0).get("state"),
                ((Timestamp) u.get(0).get("created_at")).toInstant(), (String) t.get("id"), (String) t.get("c"),
                jdbc.queryForList("""
                        select platform, name, app_version as "appVersion", created_at as "addedAt", last_seen_at as "lastSeenAt", revoked_at is not null as revoked
                          from device where user_id = ? order by created_at desc limit 20""", userId),
                jdbc.queryForList("""
                        select g.id, g.name, m.role, m.joined_at as "joinedAt", (select count(*) from group_member x where x.group_id = g.id) as members
                          from group_member m join group_chat g on g.id = m.group_id where m.user_id = ? and g.deleted_at is null order by m.joined_at desc limit 100""", userId),
                jdbc.queryForList("""
                        select c.id, c.name, m.role from circle_member m join circle c on c.id = m.circle_id
                         where m.user_id = ? and m.state = 'ACTIVE' and c.deleted_at is null order by c.name limit 100""", userId),
                jdbc.queryForList("""
                        select c.id, c.name, c.verified, (select count(*) from channel_follow f where f.channel_id = c.id) as followers, c.deleted_at is not null as closed
                          from channel c where c.owner_id = ? order by c.created_at desc""", userId),
                jdbc.queryForList("select game, rating, wins, losses, draws, updated_at as \"updatedAt\" from game_rating where user_id = ? order by game", userId),
                ban, activity,
                jdbc.queryForList("""
                        select category, state, created_at as "createdAt", decision from abuse_report where reported_user_id = ? order by created_at desc limit 50""", userId));
    }

    // ── groups and communities ───────────────────────────────────────────────────────────────────────────
    public record Page(List<Map<String, Object>> items, int page, boolean hasMore) {}

    @Transactional(readOnly = true)
    public Page groupsList(AuthenticatedUser me, String q, String sort, int page) {
        access.requirePlatform(me);
        String order = "members".equals(sort) ? "members desc" : "reports".equals(sort) ? "reports desc, g.created_at desc" : "g.created_at desc";
        int pg = clampPage(page);
        List<Map<String, Object>> rows = jdbc.queryForList("""
                select g.id, g.name, g.created_at as "createdAt", u.display_name as "createdBy", g.created_by as "createdById",
                       (select count(*) from group_member m where m.group_id = g.id) as members,
                       (select count(*) from abuse_report r where r.group_id = g.id) as reports,
                       g.only_admins_post as "onlyAdminsPost"
                  from group_chat g left join app_user u on u.id = g.created_by
                 where g.deleted_at is null and (cast(? as varchar) is null or lower(g.name) like cast(? as varchar))
                 order by""" + " " + order + " limit 51 offset ?", like(q), like(q), pg * 50);
        return page(rows, pg);
    }

    @Transactional
    public Map<String, Object> group(AuthenticatedUser me, UUID groupId, String reasonText) {
        access.requirePlatform(me);
        String why = reason(reasonText);
        List<Map<String, Object>> g = jdbc.queryForList("""
                select g.id, g.name, g.description, g.created_at as "createdAt", g.deleted_at as "deletedAt", g.only_admins_post as "onlyAdminsPost",
                       g.only_admins_invite as "onlyAdminsInvite" from group_chat g where g.id = ?""", groupId);
        if (g.isEmpty()) throw ApiException.notFound("Group");
        audit.record(me.userId(), me.deviceId(), "APP_ADMIN_GROUP_VIEWED", "group", groupId.toString(), "SUCCESS", why);
        Map<String, Object> out = new LinkedHashMap<>(g.get(0));
        out.put("members", jdbc.queryForList("""
                select m.user_id as "userId", u.display_name as "displayName", m.role, m.joined_at as "joinedAt", t.trust_id as "trustId"
                  from group_member m join app_user u on u.id = m.user_id left join exi_trust_identity t on t.user_id = m.user_id
                 where m.group_id = ? order by case m.role when 'OWNER' then 0 when 'ADMIN' then 1 else 2 end, m.joined_at limit 2000""", groupId));
        out.put("reports", jdbc.queryForList("select category, note, state, created_at as \"createdAt\" from abuse_report where group_id = ? order by created_at desc limit 50", groupId));
        return out;
    }

    @Transactional
    public Map<String, Object> removeGroup(AuthenticatedUser me, UUID groupId, String reasonText) {
        access.requirePlatform(me);
        String why = reason(reasonText);
        if (!groups.adminRemove(groupId, me.userId())) throw ApiException.notFound("Group");
        audit.record(me.userId(), me.deviceId(), "APP_ADMIN_GROUP_REMOVED", "group", groupId.toString(), "SUCCESS", why);
        jdbc.update("update abuse_report set state = 'ACTIONED', decision = ?, reviewed_by = ?, reviewed_at = ? where group_id = ? and state = 'OPEN'",
                "Group removed: " + why, me.userId(), ts(clock.instant()), groupId);
        return Map.of("removed", true);
    }

    @Transactional(readOnly = true)
    public Page communities(AuthenticatedUser me, String q, int page) {
        access.requirePlatform(me);
        int pg = clampPage(page);
        List<Map<String, Object>> rows = jdbc.queryForList("""
                select c.id, c.name, c.kind, c.sector, c.verification_status as "verification", c.created_at as "createdAt", u.display_name as "createdBy",
                       (select count(*) from circle_member m where m.circle_id = c.id and m.state = 'ACTIVE') as members
                  from circle c left join app_user u on u.id = c.created_by
                 where c.deleted_at is null and (cast(? as varchar) is null or lower(c.name) like cast(? as varchar))
                 order by members desc, c.created_at desc limit 51 offset ?""", like(q), like(q), pg * 50);
        return page(rows, pg);
    }

    // ── channels ─────────────────────────────────────────────────────────────────────────────────────────
    @Transactional(readOnly = true)
    public Page channels(AuthenticatedUser me, String q, String state, int page) {
        access.requirePlatform(me);
        String where = switch (state == null ? "" : state.toUpperCase(Locale.ROOT)) {
            case "TAKEN_DOWN" -> "c.taken_down_at is not null";
            case "CLOSED" -> "c.deleted_at is not null and c.taken_down_at is null";
            case "VERIFIED" -> "c.deleted_at is null and c.verified";
            default -> "c.deleted_at is null";
        };
        int pg = clampPage(page);
        List<Map<String, Object>> rows = jdbc.queryForList("""
                select c.id, c.name, c.description, c.verified, c.verified_org_name as "verifiedOrg", c.created_at as "createdAt", c.owner_id as "ownerId",
                       u.display_name as "owner", c.deleted_at as "closedAt", c.taken_down_at as "takenDownAt", c.taken_down_reason as "takenDownReason",
                       (select count(*) from channel_follow f where f.channel_id = c.id) as followers,
                       (select count(*) from channel_post p where p.channel_id = c.id and p.deleted_at is null) as posts,
                       (select max(p.created_at) from channel_post p where p.channel_id = c.id and p.deleted_at is null) as "lastPostAt",
                       (select count(*) from abuse_report r where r.channel_id = c.id) as reports
                  from channel c left join app_user u on u.id = c.owner_id
                 where""" + " " + where + " and (cast(? as varchar) is null or lower(c.name) like cast(? as varchar)) order by followers desc, c.created_at desc limit 51 offset ?",
                like(q), like(q), pg * 50);
        return page(rows, pg);
    }

    /** Channel posts are public (anyone can follow), so reviewers can read them. */
    @Transactional(readOnly = true)
    public List<Map<String, Object>> channelPosts(AuthenticatedUser me, UUID channelId) {
        access.requirePlatform(me);
        return jdbc.queryForList("""
                select p.id, p.text, p.link_url as "linkUrl", p.image_type is not null as "hasImage", p.created_at as "createdAt", p.edited_at as "editedAt",
                       u.display_name as "author" from channel_post p left join app_user u on u.id = p.author_id
                 where p.channel_id = ? and p.deleted_at is null order by p.created_at desc limit 100""", channelId);
    }

    @Transactional
    public Map<String, Object> takeDownChannel(AuthenticatedUser me, UUID channelId, String reasonText) {
        access.requirePlatform(me);
        String why = reason(reasonText);
        Timestamp now = ts(clock.instant());
        int n = jdbc.update("update channel set taken_down_at = ?, taken_down_reason = ?, deleted_at = coalesce(deleted_at, ?), updated_at = ? where id = ? and taken_down_at is null",
                now, why, now, now, channelId);
        if (n == 0) throw ApiException.notFound("Channel");
        audit.record(me.userId(), me.deviceId(), "APP_ADMIN_CHANNEL_TAKEN_DOWN", "channel", channelId.toString(), "SUCCESS", why);
        jdbc.update("update abuse_report set state = 'ACTIONED', decision = ?, reviewed_by = ?, reviewed_at = ? where channel_id = ? and state = 'OPEN'",
                "Channel taken down: " + why, me.userId(), now, channelId);
        return Map.of("takenDown", true);
    }

    @Transactional
    public Map<String, Object> restoreChannel(AuthenticatedUser me, UUID channelId, String reasonText) {
        access.requirePlatform(me);
        String why = reason(reasonText);
        Timestamp now = ts(clock.instant());
        int n = jdbc.update("update channel set taken_down_at = null, taken_down_reason = null, deleted_at = null, updated_at = ? where id = ? and taken_down_at is not null", now, channelId);
        if (n == 0) throw ApiException.notFound("Channel");
        audit.record(me.userId(), me.deviceId(), "APP_ADMIN_CHANNEL_RESTORED", "channel", channelId.toString(), "SUCCESS", why);
        return Map.of("restored", true);
    }

    @Transactional
    public Map<String, Object> removeChannelPost(AuthenticatedUser me, UUID channelId, UUID postId, String reasonText) {
        access.requirePlatform(me);
        String why = reason(reasonText);
        int n = jdbc.update("update channel_post set deleted_at = ? where id = ? and channel_id = ? and deleted_at is null", ts(clock.instant()), postId, channelId);
        if (n == 0) throw ApiException.notFound("Post");
        audit.record(me.userId(), me.deviceId(), "APP_ADMIN_CHANNEL_POST_REMOVED", "channel-post", postId.toString(), "SUCCESS", why);
        return Map.of("removed", true);
    }

    // ── status (end-to-end encrypted: only reported ones can be removed, never read) ──────────────────────
    @Transactional(readOnly = true)
    public List<Map<String, Object>> reportedStatus(AuthenticatedUser me) {
        access.requirePlatform(me);
        return jdbc.queryForList("""
                select r.status_id as "statusId", s.author_id as "authorId", u.display_name as "author", count(*) as reports, max(r.created_at) as "lastReportAt",
                       string_agg(distinct r.category, ', ') as categories, bool_or(s.deleted_at is null and s.expires_at > now()) as live
                  from abuse_report r join status_post s on s.id = r.status_id left join app_user u on u.id = s.author_id
                 where r.status_id is not null group by r.status_id, s.author_id, u.display_name order by max(r.created_at) desc limit 200""");
    }

    @Transactional
    public Map<String, Object> removeStatus(AuthenticatedUser me, UUID statusId, String reasonText) {
        access.requirePlatform(me);
        String why = reason(reasonText);
        if (!statuses.adminRemove(statusId)) throw ApiException.notFound("Status");
        audit.record(me.userId(), me.deviceId(), "APP_ADMIN_STATUS_REMOVED", "status", statusId.toString(), "SUCCESS", why);
        jdbc.update("update abuse_report set state = 'ACTIONED', decision = ?, reviewed_by = ?, reviewed_at = ? where status_id = ? and state = 'OPEN'",
                "Status removed: " + why, me.userId(), ts(clock.instant()), statusId);
        return Map.of("removed", true);
    }

    // ── games ────────────────────────────────────────────────────────────────────────────────────────────
    public static List<String> liveGames() {
        return Arrays.stream(GameType.values()).filter(g -> !g.isRetired()).map(Enum::name).toList();
    }

    @Transactional(readOnly = true)
    public List<Map<String, Object>> gameStats(AuthenticatedUser me, int daysParam) {
        access.requirePlatform(me);
        int days = Math.max(1, Math.min(daysParam, 180));
        Timestamp since = ts(clock.instant().minus(Duration.ofDays(days)));
        List<Map<String, Object>> out = new ArrayList<>();
        for (String g : liveGames()) {
            boolean room = GameType.valueOf(g).isRoomGame();
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("game", g);
            m.put("room", room);
            m.put("enabled", features.isOn("GAMES") && (!FeatureSwitches.known("GAME_" + g) || features.isOn("GAME_" + g)));
            if (room) {
                m.put("finished", n("select count(*) from game_room where game = ? and state = 'FINISHED' and finished_at > ?", g, since));
                m.put("started", n("select count(*) from game_room where game = ? and created_at > ?", g, since));
                m.put("playingNow", n("select count(*) from game_room where game = ? and state = 'PLAYING'", g));
                m.put("players", n("select count(distinct p.user_id) from game_room_player p join game_room r on r.id = p.room_id where r.game = ? and r.created_at > ? and not p.bot", g, since));
            } else {
                m.put("finished", n("select count(*) from game_challenge where game = ? and state = 'FINISHED' and finished_at > ?", g, since));
                m.put("started", n("select count(*) from game_challenge where game = ? and created_at > ?", g, since));
                m.put("playingNow", n("select count(*) from game_challenge where game = ? and state = 'ACCEPTED'", g));
                m.put("players", n("""
                        select count(distinct u) from (select challenger_id as u from game_challenge where game = ? and created_at > ?
                                                      union select opponent_id from game_challenge where game = ? and created_at > ?) x""", g, since, g, since));
            }
            m.put("rated", n("select count(*) from game_rating where game = ?", g));
            out.add(m);
        }
        return out;
    }

    @Transactional(readOnly = true)
    public List<Map<String, Object>> leaderboard(AuthenticatedUser me, String game) {
        access.requirePlatform(me);
        String g = parseGame(game);
        return jdbc.queryForList("""
                select r.user_id as "userId", u.display_name as "displayName", t.trust_id as "trustId", r.rating, r.wins, r.losses, r.draws,
                       r.best_streak as "bestStreak", r.updated_at as "updatedAt",
                       exists (select 1 from game_ban b where b.user_id = r.user_id and (b.until is null or b.until > now())) as banned
                  from game_rating r join app_user u on u.id = r.user_id left join exi_trust_identity t on t.user_id = r.user_id
                 where r.game = ? and u.state <> 'DELETED' order by r.rating desc, r.wins desc limit 100""", g);
    }

    @Transactional
    public Map<String, Object> resetRating(AuthenticatedUser me, UUID userId, String game, String reasonText) {
        access.requirePlatform(me);
        String why = reason(reasonText);
        String g = parseGame(game);
        int n = jdbc.update("update game_rating set rating = 1000, wins = 0, losses = 0, draws = 0, streak = 0, best_streak = 0, level = 1, updated_at = ? where user_id = ? and game = ?",
                ts(clock.instant()), userId, g);
        if (n == 0) throw ApiException.notFound("Rating");
        audit.record(me.userId(), me.deviceId(), "APP_ADMIN_RATING_RESET", "user", userId.toString(), "SUCCESS", g + " | " + why);
        return Map.of("reset", true);
    }

    @Transactional(readOnly = true)
    public List<Map<String, Object>> gameBans(AuthenticatedUser me) {
        access.requirePlatform(me);
        return jdbc.queryForList("""
                select b.user_id as "userId", u.display_name as "displayName", t.trust_id as "trustId", b.until, b.reason, b.created_at as "createdAt"
                  from game_ban b join app_user u on u.id = b.user_id left join exi_trust_identity t on t.user_id = b.user_id
                 where b.until is null or b.until > now() order by b.created_at desc""");
    }

    @Transactional
    public Map<String, Object> banFromGames(AuthenticatedUser me, UUID userId, Integer days, String reasonText) {
        access.requirePlatform(me);
        String why = reason(reasonText);
        if (me.userId().equals(userId)) throw ApiException.badRequest("You can't ban yourself.");
        if (n("select count(*) from app_user where id = ?", userId) == 0) throw ApiException.notFound("User");
        if (days != null && (days < 1 || days > 3650)) throw ApiException.badRequest("Ban for 1 to 3650 days, or leave it empty for until lifted.");
        Instant now = clock.instant();
        Timestamp until = days == null ? null : ts(now.plus(Duration.ofDays(days)));
        jdbc.update("""
                insert into game_ban (user_id, until, reason, created_by, created_at) values (?,?,?,?,?)
                on conflict (user_id) do update set until = excluded.until, reason = excluded.reason, created_by = excluded.created_by, created_at = excluded.created_at""",
                userId, until, why, me.userId(), ts(now));
        audit.record(me.userId(), me.deviceId(), "APP_ADMIN_GAME_BAN", "user", userId.toString(), "SUCCESS", (days == null ? "until lifted" : days + " days") + " | " + why);
        return Map.of("banned", true);
    }

    @Transactional
    public Map<String, Object> liftGameBan(AuthenticatedUser me, UUID userId, String reasonText) {
        access.requirePlatform(me);
        String why = reason(reasonText);
        if (jdbc.update("delete from game_ban where user_id = ?", userId) == 0) throw ApiException.notFound("Ban");
        audit.record(me.userId(), me.deviceId(), "APP_ADMIN_GAME_BAN_LIFTED", "user", userId.toString(), "SUCCESS", why);
        return Map.of("lifted", true);
    }

    static String parseGame(String game) {
        String g = game == null ? "" : game.trim().toUpperCase(Locale.ROOT);
        if (!liveGames().contains(g)) throw ApiException.badRequest("Unknown game.");
        return g;
    }

    // ── feature switches ─────────────────────────────────────────────────────────────────────────────────
    @Transactional(readOnly = true)
    public List<FeatureSwitches.View> switches(AuthenticatedUser me) {
        access.requirePlatform(me);
        return features.list();
    }

    @Transactional
    public List<FeatureSwitches.View> setSwitch(AuthenticatedUser me, String key, boolean enabled, String message, String reasonText) {
        access.requireSuperAdmin(me);
        String why = reason(reasonText);
        features.save(key, enabled, message, me.userId());
        audit.record(me.userId(), me.deviceId(), "APP_ADMIN_SWITCH_SAVED", "feature", key, "SUCCESS", (enabled ? "ON" : "OFF") + " | " + why);
        return features.list();
    }

    // ── official announcements (8 Dec: "whatsapp if any new feature launches it posts status which can be
    // viewed by all users and chat as well") ───────────────────────────────────────────────────────────
    /** Super admin: a presigned upload URL for the announcement's optional image/video (11 Dec: used by every
     * chosen destination - Channel, Chat and Status). See OfficialMediaStore. */
    public Map<String, Object> presignAnnouncementMedia(AuthenticatedUser me, String contentType) {
        access.requireSuperAdmin(me);
        if (!media.enabled()) throw ApiException.badRequest("Image/video isn't configured for announcements yet.");
        String ct = contentType == null ? "" : contentType.trim().toLowerCase(Locale.ROOT);
        String ext = switch (ct) {
            case "image/jpeg" -> "jpg";
            case "image/png" -> "png";
            case "image/webp" -> "webp";
            case "image/gif" -> "gif";
            case "video/mp4" -> "mp4";
            case "video/quicktime" -> "mov";
            case "video/webm" -> "webm";
            default -> null;
        };
        if (ext == null) throw ApiException.badRequest("Unsupported file type: " + contentType);
        String kind = ct.startsWith("video/") ? "video" : "image";
        String key = media.newKey(ext);
        java.net.URI uploadUrl = media.presignPut(key, ct, Duration.ofMinutes(10));
        return Map.of("key", key, "mediaType", kind, "uploadUrl", uploadUrl.toString(), "publicUrl", media.publicUrl(key));
    }

    /** 11 Dec (announcements phase 1): where an announcement can go. Any combination; at least one. */
    public static final List<String> ANNOUNCEMENT_DESTINATIONS = List.of("CHANNEL", "CHAT", "STATUS");

    /** Old callers (no title, all destinations). */
    public Map<String, Object> postAnnouncement(AuthenticatedUser me, String text, String reasonText, String mediaKey, String mediaType) {
        return postAnnouncement(me, null, text, reasonText, mediaKey, mediaType, null);
    }

    @Transactional
    public Map<String, Object> postAnnouncement(AuthenticatedUser me, String titleText, String text, String reasonText, String mediaKey, String mediaType,
                                                List<String> destinationList) {
        access.requireSuperAdmin(me);
        String why = reason(reasonText);
        String title = titleText == null ? "" : titleText.trim();
        if (title.length() > 120) throw ApiException.badRequest("Keep the title under 120 characters.");
        String body = text == null ? "" : text.trim();
        if (body.isEmpty()) throw ApiException.badRequest("Announcement text is required.");
        if (body.length() > 2000) throw ApiException.badRequest("Announcement text is too long.");
        // 11 Dec: where it goes - any combination of the three; none given = all (older console).
        java.util.LinkedHashSet<String> dest = new java.util.LinkedHashSet<>();
        for (String d : destinationList == null || destinationList.isEmpty() ? ANNOUNCEMENT_DESTINATIONS : destinationList) {
            String v = d == null ? "" : d.trim().toUpperCase(Locale.ROOT);
            if (!ANNOUNCEMENT_DESTINATIONS.contains(v)) throw ApiException.badRequest("Unknown destination: " + d);
            dest.add(v);
        }
        boolean toChannel = dest.contains("CHANNEL"), toChat = dest.contains("CHAT"), toStatus = dest.contains("STATUS");
        // The title goes in bold at the top of the text (the apps already show *bold*), so every app - old ones
        // included - shows it the same way in all three places.
        String full = title.isEmpty() ? body : "*" + title.replace("*", "") + "*\n\n" + body;
        // Optional image/video, now for EVERY chosen destination (11 Dec owner decision; Channel included). Verify
        // the object is really there before anything goes out, so a dropped upload can't leave a broken link.
        boolean hasMedia = mediaKey != null && !mediaKey.isBlank();
        String kind = hasMedia ? (("video".equals(mediaType)) ? "video" : "image") : null;
        String mediaUrl = null;
        if (hasMedia) {
            if (!media.enabled()) throw ApiException.badRequest("Image/video isn't configured for announcements yet.");
            if (!mediaKey.startsWith("official/announcements/")) throw ApiException.badRequest("That attachment isn't an announcement upload.");
            if (media.size(mediaKey) <= 0) throw ApiException.badRequest("That upload didn't finish - please attach the file again.");
            mediaUrl = media.publicUrl(mediaKey);
        }
        Instant now = clock.instant();
        Timestamp nowTs = ts(now);
        UUID postId = null, statusId = null;
        if (toChannel) {
            postId = UUID.randomUUID();
            // Channel posts carry the same public link as Chat and Status (media_url/media_type, V97); the apps honour
            // it only on the official account's posts.
            jdbc.update("insert into channel_post (id, channel_id, author_id, text, media_url, media_type, created_at) values (?, ?, ?, ?, ?, ?, ?)",
                    postId, OfficialAccount.CHANNEL_ID, OfficialAccount.USER_ID, full, mediaUrl, kind, nowTs);
        }
        if (toStatus) {
            statusId = UUID.randomUUID();
            // The mobile app's status payload is framed as JSON (StatusBody: kind/text/bg/sentAt) - see
            // features/status/model.ts. This account's status is deliberately plaintext, never real ciphertext:
            // only this super-admin-gated endpoint can write one (see StatusVisibility and
            // OfficialAccount.STATUS_AUDIENCE_EVERYONE). With media, "mediaUrl" is a plain public (CloudFront)
            // link the apps show directly (official account only).
            String payloadJson = hasMedia
                    ? "{\"kind\":\"" + kind + "\",\"text\":\"" + jsonEscape(full) + "\",\"mediaUrl\":\"" + jsonEscape(mediaUrl)
                            + "\",\"bg\":\"#4F6BFF\",\"sentAt\":\"" + now + "\"}"
                    : "{\"kind\":\"text\",\"text\":\"" + jsonEscape(full) + "\",\"bg\":\"#4F6BFF\",\"sentAt\":\"" + now + "\"}";
            jdbc.update("insert into status_post (id, author_id, content_type, ciphertext, audience, created_at, expires_at) values (?, ?, ?, ?, ?, ?, ?)",
                    statusId, OfficialAccount.USER_ID, hasMedia ? kind : "text", payloadJson.getBytes(StandardCharsets.UTF_8),
                    OfficialAccount.STATUS_AUDIENCE_EVERYONE, nowTs, ts(now.plus(Duration.ofHours(24))));
        }
        long audience = n("select count(*) from app_user where state = 'ACTIVE' and id <> ?", OfficialAccount.USER_ID);
        UUID announcementId = UUID.randomUUID();
        jdbc.update("insert into official_announcement (id, title, text, media_url, media_type, channel_post_id, status_id, posted_by, posted_at, destinations, audience_size) " +
                        "values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                announcementId, title.isEmpty() ? null : title, body, mediaUrl, kind, postId, statusId, me.userId(), nowTs, String.join(",", dest), (int) audience);
        audit.record(me.userId(), me.deviceId(), "APP_ADMIN_ANNOUNCEMENT_POSTED", "official-account", announcementId.toString(), "SUCCESS",
                why + " | to=" + String.join(",", dest) + (hasMedia ? " | media=" + kind : ""));
        // Chat: a real direct message to every active user, via AnnouncementChatFanOut after this transaction commits
        // (large fan-out; must not hold up this HTTP response or this DB transaction). It records chat_sent/chat_failed.
        if (toChat) events.publishEvent(new DomainEvents.AnnouncementPosted(announcementId, full, now, mediaUrl, kind));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("announcementId", announcementId);
        out.put("channelPostId", postId);
        out.put("statusId", statusId);
        out.put("destinations", List.copyOf(dest));
        return out;
    }

    /** Who an announcement would reach right now (shown before publishing). */
    @Transactional(readOnly = true)
    public Map<String, Object> announcementAudience(AuthenticatedUser me) {
        access.requireSuperAdmin(me);
        return Map.of(
                "activeUsers", n("select count(*) from app_user where state = 'ACTIVE' and id <> ?", OfficialAccount.USER_ID),
                "channelFollowers", n("select count(*) from channel_follow where channel_id = ?", OfficialAccount.CHANNEL_ID));
    }

    // 10 Dec: "I should also able to delete that announcement" - history + delete. 11 Dec (phase 1): the history
    // carries what the redesigned console shows - title, destinations, media, audience, chat delivery and status
    // views - plus real totals for the top cards (nothing estimated or made up; scheduled/drafts come in phase 2).
    @Transactional
    public Map<String, Object> listAnnouncements(AuthenticatedUser me) {
        access.requireSuperAdmin(me);
        // Status views disappear with the 24 h status; keep the highest count seen on the announcement itself.
        jdbc.update("""
                update official_announcement a set status_views = v.cnt
                  from (select s.status_id, count(*) as cnt from status_view s group by s.status_id) v
                 where v.status_id = a.status_id and v.cnt > a.status_views""");
        List<Map<String, Object>> items = jdbc.queryForList("""
                select id as "announcementId", title, text, media_type as "mediaType", media_url as "mediaUrl", destinations,
                       audience_size as "audienceSize", chat_sent as "chatSent", chat_failed as "chatFailed", status_views as "statusViews",
                       posted_at as "postedAt", deleted_at as "deletedAt",
                       case when deleted_at is not null then 'DELETED' else 'PUBLISHED' end as status
                  from official_announcement order by posted_at desc limit 200""");
        Map<String, Object> totals = jdbc.queryForMap("""
                select count(*) as total,
                       count(*) filter (where deleted_at is null) as published,
                       count(*) filter (where deleted_at is not null) as deleted,
                       coalesce(sum(coalesce(chat_sent, 0)) filter (where deleted_at is null), 0) as "chatDelivered",
                       coalesce(sum(status_views), 0) as "statusViews"
                  from official_announcement""");
        totals.put("scheduled", 0);
        totals.put("drafts", 0);
        return Map.of("totals", totals, "items", items);
    }

    @Transactional
    public Map<String, Object> deleteAnnouncement(AuthenticatedUser me, UUID announcementId, String reasonText) {
        access.requireSuperAdmin(me);
        String why = reason(reasonText);
        List<Map<String, Object>> rows = jdbc.queryForList(
                "select channel_post_id as \"channelPostId\", status_id as \"statusId\", posted_at as \"postedAt\", deleted_at as \"deletedAt\" " +
                        "from official_announcement where id = ?", announcementId);
        if (rows.isEmpty()) throw ApiException.notFound("Announcement");
        if (rows.get(0).get("deletedAt") != null) throw ApiException.badRequest("Already deleted.");
        UUID channelPostId = (UUID) rows.get(0).get("channelPostId");
        UUID statusId = (UUID) rows.get(0).get("statusId");
        Object postedRaw = rows.get(0).get("postedAt");
        Instant postedAt = postedRaw instanceof Timestamp t ? t.toInstant()
                : postedRaw instanceof java.time.OffsetDateTime o ? o.toInstant() : clock.instant();
        jdbc.update("update official_announcement set deleted_at = ?, deleted_by = ? where id = ?", ts(clock.instant()), me.userId(), announcementId);
        // Best-effort: either leg may already be gone (an admin removed it separately via moderation) -
        // that's not a reason to fail the whole delete.
        if (channelPostId != null) try { removeChannelPost(me, OfficialAccount.CHANNEL_ID, channelPostId, why); } catch (ApiException ignored) { }
        if (statusId != null) try { removeStatus(me, statusId, why); } catch (ApiException ignored) { }
        audit.record(me.userId(), me.deviceId(), "APP_ADMIN_ANNOUNCEMENT_DELETED", "official-account", announcementId.toString(), "SUCCESS", why);
        events.publishEvent(new DomainEvents.AnnouncementRetracted(announcementId, postedAt, clock.instant()));
        return Map.of("deleted", true);
    }

    // ── helpers ──────────────────────────────────────────────────────────────────────────────────────────
    private Page page(List<Map<String, Object>> rows, int pg) {
        boolean more = rows.size() > 50;
        return new Page(more ? rows.subList(0, 50) : rows, pg, more);
    }

    private long n(String sql, Object... args) {
        Long v = jdbc.queryForObject(sql, Long.class, args);
        return v == null ? 0 : v;
    }

    private static Timestamp ts(Instant i) { return Timestamp.from(i); }

    /** Minimal JSON-string escaping for the official-announcement status payload (see postAnnouncement). */
    private static String jsonEscape(String s) {
        StringBuilder out = new StringBuilder(s.length() + 8);
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            switch (c) {
                case '"' -> out.append("\\\"");
                case '\\' -> out.append("\\\\");
                case '\n' -> out.append("\\n");
                case '\r' -> out.append("\\r");
                case '\t' -> out.append("\\t");
                default -> { if (c < 0x20) out.append(String.format("\\u%04x", (int) c)); else out.append(c); }
            }
        }
        return out.toString();
    }

    /** Super admin: consumer-group lag + publish/consume counters, or {enabled:false} when Kafka is off. */
    public Map<String, Object> kafkaStats(AuthenticatedUser me) {
        access.requireSuperAdmin(me);
        KafkaAdminStatsService svc = kafkaStats.getIfAvailable();
        if (svc == null) return Map.of("enabled", false);
        KafkaAdminStatsService.Stats s = svc.stats();
        List<Map<String, Object>> groupRows = new ArrayList<>();
        for (KafkaAdminStatsService.GroupStats g : s.groups()) {
            groupRows.add(mapOf("group", g.group(), "topic", g.topic(), "partitionCount", g.partitionCount(),
                    "lag", g.hasCommittedOffsets() ? g.lag() : null, "active", g.hasCommittedOffsets()));
        }
        KafkaAdminStatsService.LastErrorView le = s.lastError();
        Map<String, Object> lastError = le == null ? null : mapOf("type", le.type(), "message", le.message(), "at", le.at(), "topic", le.topic());
        return mapOf("enabled", true, "published", s.published(), "consumedTotal", s.consumedTotal(),
                "publishFailed", s.publishFailed(), "groups", groupRows, "lastError", lastError);
    }

    private static Map<String, Object> mapOf(Object... kv) {
        Map<String, Object> m = new LinkedHashMap<>();
        for (int i = 0; i < kv.length; i += 2) m.put((String) kv[i], kv[i + 1]);
        return m;
    }
}
