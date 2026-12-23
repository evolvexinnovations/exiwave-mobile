package com.exiwave.channels;

import com.exiwave.common.audit.AuditService;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.events.DomainEvents;
import com.exiwave.common.lifecycle.AccountDataEraser;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.transfer.TransferService;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.*;

/**
 * 23 Dec (tester rows 36–43 + owner mockup "Channel – Status tab"): a channel's Status. Owners / admins post a photo,
 * video or text; it shows on the channel's Status tab and to followers on their Status tab, and disappears after its
 * validity (6 h – 7 days, default 24 h). Admins see how many people viewed each one and who (names only, never phone
 * numbers). Like channel posts, channel statuses are public (not end-to-end encrypted). The photo / video goes up as a
 * "status" transfer pinned to the channel status, so it is kept exactly as long as the status.
 */
@Service
public class ChannelStatusService implements AccountDataEraser {
    static final Set<Integer> HOURS = Set.of(6, 12, 24, 48, 72, 168);

    private final JdbcTemplate jdbc;
    private final ChannelRepositories.Channels channels;
    private final ChannelRepositories.Admins admins;
    private final ChannelRepositories.Follows follows;
    private final TransferService transfers;
    private final RateLimiter rateLimiter;
    private final AuditService audit;
    private final ApplicationEventPublisher events;
    private final Clock clock;

    public ChannelStatusService(JdbcTemplate jdbc, ChannelRepositories.Channels channels, ChannelRepositories.Admins admins, ChannelRepositories.Follows follows,
                                TransferService transfers, RateLimiter rateLimiter, AuditService audit, ApplicationEventPublisher events, Clock clock) {
        this.jdbc = jdbc; this.channels = channels; this.admins = admins; this.follows = follows; this.transfers = transfers;
        this.rateLimiter = rateLimiter; this.audit = audit; this.events = events; this.clock = clock;
    }

    public record CreateChannelStatus(@NotBlank @Pattern(regexp = "image|video|text") String kind, @Size(max = 700) String text,
                                      @Size(max = 16) @Pattern(regexp = "#[0-9A-Fa-f]{6}") String bg, UUID mediaTransferId,
                                      @Size(max = 100) String mimeType, Integer width, Integer height, Integer durationMs, Integer hours) {}
    /** viewCount / viewed: admins get the count; everyone gets whether they viewed it. */
    public record ChannelStatusView(UUID id, UUID channelId, String kind, String text, String bg, UUID mediaTransferId, String mimeType,
                                    Integer width, Integer height, Integer durationMs, Instant createdAt, Instant expiresAt, Long viewCount, boolean viewed) {}
    public record Viewer(UUID userId, String displayName, Instant avatarUpdatedAt, Instant viewedAt) {}
    public record Viewers(long total, List<Viewer> viewers) {}
    /** For a follower's Status tab: a followed channel with live statuses. */
    public record FeedChannel(UUID channelId, String name, boolean verified, Instant avatarUpdatedAt, int count, int unseen, Instant latestAt) {}

    private Channel active(UUID id) {
        Channel c = channels.findById(id).orElseThrow(() -> ApiException.notFound("Channel"));
        if (c.isDeleted()) throw ApiException.notFound("Channel");
        return c;
    }
    private boolean isAdmin(UUID channelId, UUID user) { return admins.existsById(new ChannelEntities.MemberKey(channelId, user)); }
    private boolean blocked(UUID user, UUID channel) {
        return Boolean.TRUE.equals(jdbc.queryForObject("select exists(select 1 from channel_block where user_id = ? and channel_id = ?)", Boolean.class, user, channel));
    }

    @Transactional
    public ChannelStatusView post(AuthenticatedUser me, UUID channelId, CreateChannelStatus req) {
        Channel c = active(channelId);
        if (!isAdmin(channelId, me.userId())) throw ApiException.forbidden("Only channel admins can post a status.");
        rateLimiter.check("channel:status:" + channelId, 50, Duration.ofDays(1));
        int hours = req.hours() == null ? 24 : req.hours();
        if (!HOURS.contains(hours)) throw ApiException.badRequest("A channel status lasts 6, 12, 24, 48 or 72 hours, or 7 days.");
        boolean media = !"text".equals(req.kind());
        String text = req.text() == null ? null : req.text().trim();
        if (!media && (text == null || text.isEmpty())) throw ApiException.badRequest("Write something for a text status.");
        if (media && req.mediaTransferId() == null) throw ApiException.badRequest("Add the photo or video first.");
        if (media && req.mimeType() != null && !req.mimeType().startsWith("image".equals(req.kind()) ? "image/" : "video/")) throw ApiException.badRequest("The file doesn't match the status type.");
        Instant now = clock.instant();
        UUID id = UUID.randomUUID();
        Instant expires = now.plus(Duration.ofHours(hours));
        if (media) transfers.pinToStatus(me.userId(), req.mediaTransferId(), id, expires);
        jdbc.update("insert into channel_status(id, channel_id, author_id, kind, text, bg, media_transfer_id, mime_type, width, height, duration_ms, created_at, expires_at) values (?,?,?,?,?,?,?,?,?,?,?,?,?)",
                id, channelId, me.userId(), req.kind(), text == null || text.isEmpty() ? null : text, media ? null : req.bg(), media ? req.mediaTransferId() : null,
                media ? req.mimeType() : null, req.width(), req.height(), req.durationMs(), Timestamp.from(now), Timestamp.from(expires));
        audit.success(me.userId(), me.deviceId(), "CHANNEL_STATUS_POSTED", "channel", channelId.toString());
        for (ChannelEntities.Follow f : follows.findByChannelIdAndMutedFalse(channelId)) {
            if (f.userId.equals(me.userId())) continue;
            events.publishEvent(new DomainEvents.PushRequested(f.userId, null, "channel.status", "cstatus:" + id + ":" + f.userId,
                    Map.of("channelId", channelId.toString(), "channelName", c.getName(), "statusId", id.toString()), false, false));
        }
        return list(me, channelId).stream().filter(s -> s.id().equals(id)).findFirst().orElseThrow();
    }

    /** Live statuses, newest first (as in the mockup's vertical list). */
    @Transactional(readOnly = true)
    public List<ChannelStatusView> list(AuthenticatedUser me, UUID channelId) {
        active(channelId);
        if (blocked(me.userId(), channelId)) throw ApiException.notFound("Channel");
        boolean admin = isAdmin(channelId, me.userId());
        return jdbc.query("select s.*, (select count(*) from channel_status_view v where v.status_id = s.id) as views, "
                        + "exists(select 1 from channel_status_view v where v.status_id = s.id and v.user_id = ?) as viewed "
                        + "from channel_status s where s.channel_id = ? and s.deleted_at is null and s.expires_at > ? order by s.created_at desc",
                (rs, i) -> new ChannelStatusView(rs.getObject("id", UUID.class), channelId, rs.getString("kind"), rs.getString("text"), rs.getString("bg"),
                        rs.getObject("media_transfer_id", UUID.class), rs.getString("mime_type"), (Integer) rs.getObject("width"), (Integer) rs.getObject("height"),
                        (Integer) rs.getObject("duration_ms"), rs.getTimestamp("created_at").toInstant(), rs.getTimestamp("expires_at").toInstant(),
                        admin ? rs.getLong("views") : null, rs.getBoolean("viewed")),
                me.userId(), channelId, Timestamp.from(clock.instant()));
    }

    /** A follower opened it. The channel's own admins don't count as views. */
    @Transactional
    public void view(AuthenticatedUser me, UUID channelId, UUID statusId) {
        live(channelId, statusId);
        if (blocked(me.userId(), channelId) || isAdmin(channelId, me.userId())) return;
        jdbc.update("insert into channel_status_view(status_id, user_id, viewed_at) values (?,?,?) on conflict do nothing", statusId, me.userId(), Timestamp.from(clock.instant()));
    }

    /** Admins: who viewed it, newest first (names only). */
    @Transactional(readOnly = true)
    public Viewers viewers(AuthenticatedUser me, UUID channelId, UUID statusId) {
        if (!isAdmin(channelId, me.userId())) throw ApiException.forbidden("Only channel admins can see who viewed a status.");
        exists(channelId, statusId);
        Long total = jdbc.queryForObject("select count(*) from channel_status_view where status_id = ?", Long.class, statusId);
        List<Viewer> list = jdbc.query("select v.user_id, u.display_name, u.avatar_updated_at, v.viewed_at from channel_status_view v join app_user u on u.id = v.user_id "
                        + "where v.status_id = ? order by v.viewed_at desc limit 500",
                (rs, i) -> new Viewer(rs.getObject(1, UUID.class), rs.getString(2), rs.getTimestamp(3) == null ? null : rs.getTimestamp(3).toInstant(), rs.getTimestamp(4).toInstant()), statusId);
        return new Viewers(total == null ? 0 : total, list);
    }

    @Transactional
    public void delete(AuthenticatedUser me, UUID channelId, UUID statusId) {
        if (!isAdmin(channelId, me.userId())) throw ApiException.forbidden("Only channel admins can delete a status.");
        exists(channelId, statusId);
        jdbc.update("update channel_status set deleted_at = ?, media_released = true where id = ? and deleted_at is null", Timestamp.from(clock.instant()), statusId);
        transfers.releaseStatusMedia(List.of(statusId));
        audit.success(me.userId(), me.deviceId(), "CHANNEL_STATUS_DELETED", "channel", channelId.toString());
    }

    /** Followed channels with live statuses, for the Status tab (blocked / closed channels left out). */
    @Transactional(readOnly = true)
    public List<FeedChannel> feed(AuthenticatedUser me) {
        return jdbc.query("select c.id, c.name, c.verified, c.avatar_updated_at, count(s.id) as n, "
                        + "count(s.id) filter (where not exists (select 1 from channel_status_view v where v.status_id = s.id and v.user_id = ?)) as unseen, max(s.created_at) as latest "
                        + "from channel_follow f join channel c on c.id = f.channel_id join channel_status s on s.channel_id = c.id "
                        + "where f.user_id = ? and c.deleted_at is null and s.deleted_at is null and s.expires_at > ? "
                        + "and not exists (select 1 from channel_block b where b.user_id = f.user_id and b.channel_id = c.id) "
                        + "group by c.id, c.name, c.verified, c.avatar_updated_at order by latest desc",
                (rs, i) -> new FeedChannel(rs.getObject(1, UUID.class), rs.getString(2), rs.getBoolean(3), rs.getTimestamp(4) == null ? null : rs.getTimestamp(4).toInstant(),
                        rs.getInt(5), rs.getInt(6), rs.getTimestamp(7).toInstant()),
                me.userId(), me.userId(), Timestamp.from(clock.instant()));
    }

    /** Media access for a pinned transfer: anyone who could open the channel while the status is live. */
    public boolean canViewMedia(UUID statusId, UUID viewer) {
        return Boolean.TRUE.equals(jdbc.queryForObject("select exists(select 1 from channel_status s join channel c on c.id = s.channel_id "
                + "where s.id = ? and s.deleted_at is null and s.expires_at > ? and c.deleted_at is null "
                + "and not exists (select 1 from channel_block b where b.user_id = ? and b.channel_id = c.id))", Boolean.class, statusId, Timestamp.from(clock.instant()), viewer));
    }

    /** Expired statuses: free their photo / video (the rows stay hidden by the expiry check). */
    @Scheduled(fixedDelayString = "${exiwave.channels.status-expiry-interval:PT5M}", initialDelayString = "PT1M")
    @Transactional
    public int expire() {
        List<UUID> ids = jdbc.queryForList("select id from channel_status where media_released = false and expires_at <= ? limit 500", UUID.class, Timestamp.from(clock.instant()));
        if (ids.isEmpty()) return 0;
        for (UUID id : ids) jdbc.update("update channel_status set media_released = true where id = ?", id);
        transfers.releaseStatusMedia(ids);
        return ids.size();
    }

    private void live(UUID channelId, UUID statusId) {
        Boolean ok = jdbc.queryForObject("select exists(select 1 from channel_status where id = ? and channel_id = ? and deleted_at is null and expires_at > ?)",
                Boolean.class, statusId, channelId, Timestamp.from(clock.instant()));
        if (!Boolean.TRUE.equals(ok)) throw ApiException.notFound("Status");
    }
    private void exists(UUID channelId, UUID statusId) {
        Boolean ok = jdbc.queryForObject("select exists(select 1 from channel_status where id = ? and channel_id = ? and deleted_at is null)", Boolean.class, statusId, channelId);
        if (!Boolean.TRUE.equals(ok)) throw ApiException.notFound("Status");
    }

    @Override public String domain() { return "channel-status"; }

    @Override
    public void eraseUserData(UUID userId) {
        jdbc.update("delete from channel_status_view where user_id = ?", userId);
        jdbc.update("update channel_status set deleted_at = coalesce(deleted_at, now()) where author_id = ?", userId);
    }
}
