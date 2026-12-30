package com.exiwave.channels;

import com.exiwave.common.audit.AuditService;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.events.DomainEvents;
import com.exiwave.common.lifecycle.AccountDataEraser;
import com.exiwave.common.security.AuthenticatedUser;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * 30 Dec (owner, WhatsApp "Channel admin invite" screens): the owner or an admin invites someone; they become an admin
 * only when they accept ("Accept invite"), within 7 days. The phone also sends the invite as a chat message with a
 * link that opens it. And the owner can transfer ownership to one of the channel's admins (the old owner stays an admin).
 * The older direct POST /channels/{id}/admins is left as it was (tester row 35).
 */
@Service
public class ChannelAdminInviteService implements AccountDataEraser {
    static final Duration TTL = Duration.ofDays(7);

    private final JdbcTemplate jdbc;
    private final ChannelRepositories.Channels channels;
    private final ChannelRepositories.Admins admins;
    private final ChannelRepositories.Follows follows;
    private final AuditService audit;
    private final ApplicationEventPublisher events;
    private final Clock clock;

    public ChannelAdminInviteService(JdbcTemplate jdbc, ChannelRepositories.Channels channels, ChannelRepositories.Admins admins,
                                     ChannelRepositories.Follows follows, AuditService audit, ApplicationEventPublisher events, Clock clock) {
        this.jdbc = jdbc; this.channels = channels; this.admins = admins; this.follows = follows;
        this.audit = audit; this.events = events; this.clock = clock;
    }

    /** Names only, never phone numbers. status: PENDING, ACCEPTED, DECLINED, REVOKED or EXPIRED. */
    public record InviteView(UUID id, UUID channelId, String channelName, Instant channelAvatarUpdatedAt, long followers,
                             UUID inviterId, String inviterName, UUID inviteeId, String inviteeName, String status,
                             Instant createdAt, Instant expiresAt) {}
    public record InviteRequest(UUID userId) {}
    public record TransferRequest(UUID userId) {}
    public record AdminView(UUID userId, String displayName, String role) {}

    private record Row(UUID id, UUID channelId, UUID inviteeId, UUID inviterId, String status, Instant createdAt, Instant expiresAt) {}
    private static final RowMapper<Row> ROW = (rs, i) -> new Row(rs.getObject("id", UUID.class), rs.getObject("channel_id", UUID.class),
            rs.getObject("invitee_id", UUID.class), rs.getObject("inviter_id", UUID.class), rs.getString("status"),
            rs.getTimestamp("created_at").toInstant(), rs.getTimestamp("expires_at").toInstant());

    @Transactional
    public InviteView invite(AuthenticatedUser me, UUID channelId, UUID userId) {
        Channel c = active(channelId);
        if (role(channelId, me.userId()) == null) throw ApiException.forbidden("Only channel admins can invite admins.");
        if (userId == null) throw ApiException.badRequest("Choose who to invite.");
        if (userId.equals(me.userId())) throw ApiException.badRequest("You're already an admin of this channel.");
        if (name(userId) == null) throw ApiException.notFound("User");
        if (role(channelId, userId) != null) throw ApiException.badRequest("They're already an admin of this channel.");
        Instant now = clock.instant();
        jdbc.update("update channel_admin_invite set status = 'EXPIRED', decided_at = ? where channel_id = ? and invitee_id = ? and status = 'PENDING' and expires_at < ?",
                Timestamp.from(now), channelId, userId, Timestamp.from(now));
        Row existing = jdbc.query("select * from channel_admin_invite where channel_id = ? and invitee_id = ? and status = 'PENDING'", ROW, channelId, userId)
                .stream().findFirst().orElse(null);
        if (existing != null) return view(existing, c);
        Integer adminsNow = jdbc.queryForObject("select count(*) from channel_admin where channel_id = ?", Integer.class, channelId);
        Integer pending = jdbc.queryForObject("select count(*) from channel_admin_invite where channel_id = ? and status = 'PENDING'", Integer.class, channelId);
        if ((adminsNow == null ? 0 : adminsNow) + (pending == null ? 0 : pending) >= ChannelService.MAX_ADMINS)
            throw ApiException.badRequest("A channel can have up to " + ChannelService.MAX_ADMINS + " admins.");
        UUID id = UUID.randomUUID();
        jdbc.update("insert into channel_admin_invite (id, channel_id, invitee_id, inviter_id, status, created_at, expires_at) values (?,?,?,?, 'PENDING', ?, ?)",
                id, channelId, userId, me.userId(), Timestamp.from(now), Timestamp.from(now.plus(TTL)));
        audit.record(me.userId(), me.deviceId(), "CHANNEL_ADMIN_INVITED", "channel", channelId.toString(), "SUCCESS", userId.toString());
        events.publishEvent(new DomainEvents.PushRequested(userId, null, "channel.admin-invite", "cainv:" + id,
                Map.of("inviteId", id.toString(), "channelId", channelId.toString(), "channelName", c.getName(), "inviterName", nz(name(me.userId()))), false, false));
        return view(load(id), c);
    }

    @Transactional(readOnly = true)
    public InviteView get(AuthenticatedUser me, UUID inviteId) {
        Row r = load(inviteId);
        Channel c = channels.findById(r.channelId()).orElseThrow(() -> ApiException.notFound("Invite"));
        boolean mine = me.userId().equals(r.inviteeId()) || me.userId().equals(r.inviterId()) || role(r.channelId(), me.userId()) != null;
        if (!mine) throw ApiException.notFound("Invite");
        return view(r, c);
    }

    /** Invites waiting for me. */
    @Transactional(readOnly = true)
    public List<InviteView> mine(AuthenticatedUser me) {
        return jdbc.query("select * from channel_admin_invite where invitee_id = ? and status = 'PENDING' and expires_at > ? order by created_at desc", ROW,
                        me.userId(), Timestamp.from(clock.instant())).stream()
                .flatMap(r -> channels.findById(r.channelId()).filter(c -> !c.isDeleted()).map(c -> view(r, c)).stream()).toList();
    }

    /** A channel's admins and the invites still waiting (owner and admins only). */
    @Transactional(readOnly = true)
    public Map<String, Object> admins(AuthenticatedUser me, UUID channelId) {
        Channel c = active(channelId);
        if (role(channelId, me.userId()) == null) throw ApiException.forbidden("Only channel admins can see this.");
        List<AdminView> list = admins.findByChannelId(channelId).stream()
                .map(a -> new AdminView(a.userId, nz(name(a.userId)), a.userId.equals(c.getOwnerId()) ? "OWNER" : a.role))
                .sorted((a, b) -> "OWNER".equals(a.role()) ? -1 : "OWNER".equals(b.role()) ? 1 : a.displayName().compareToIgnoreCase(b.displayName())).toList();
        List<InviteView> pending = jdbc.query("select * from channel_admin_invite where channel_id = ? and status = 'PENDING' and expires_at > ? order by created_at desc", ROW,
                channelId, Timestamp.from(clock.instant())).stream().map(r -> view(r, c)).toList();
        return Map.of("admins", list, "pending", pending);
    }

    @Transactional
    public InviteView accept(AuthenticatedUser me, UUID inviteId) {
        Row r = forInvitee(me, inviteId);
        Channel c = active(r.channelId());
        if (role(r.channelId(), r.inviterId()) == null) throw ApiException.invalidState("This invite is no longer valid.");
        Instant now = clock.instant();
        if (role(r.channelId(), me.userId()) == null) {
            if (admins.findByChannelId(r.channelId()).size() >= ChannelService.MAX_ADMINS)
                throw ApiException.badRequest("This channel already has " + ChannelService.MAX_ADMINS + " admins.");
            admins.save(new ChannelEntities.Admin(r.channelId(), me.userId(), "ADMIN", now));
            if (!follows.existsById(new ChannelEntities.MemberKey(r.channelId(), me.userId())))
                follows.save(new ChannelEntities.Follow(r.channelId(), me.userId(), now));
        }
        decide(r.id(), "ACCEPTED", now);
        audit.record(me.userId(), me.deviceId(), "CHANNEL_ADMIN_INVITE_ACCEPTED", "channel", r.channelId().toString(), "SUCCESS", r.id().toString());
        events.publishEvent(new DomainEvents.PushRequested(r.inviterId(), null, "channel.admin-accepted", "cainvok:" + r.id(),
                Map.of("channelId", r.channelId().toString(), "channelName", c.getName(), "name", nz(name(me.userId()))), false, false));
        return view(load(r.id()), c);
    }

    @Transactional
    public void decline(AuthenticatedUser me, UUID inviteId) {
        Row r = forInvitee(me, inviteId);
        decide(r.id(), "DECLINED", clock.instant());
        audit.record(me.userId(), me.deviceId(), "CHANNEL_ADMIN_INVITE_DECLINED", "channel", r.channelId().toString(), "SUCCESS", r.id().toString());
    }

    /** The owner, or the admin who sent it, takes a waiting invite back. */
    @Transactional
    public void revoke(AuthenticatedUser me, UUID channelId, UUID inviteId) {
        Row r = load(inviteId);
        Channel c = active(channelId);
        if (!r.channelId().equals(channelId)) throw ApiException.notFound("Invite");
        if (!me.userId().equals(c.getOwnerId()) && !me.userId().equals(r.inviterId())) throw ApiException.forbidden("Only the owner or the admin who sent it can cancel an invite.");
        if (!"PENDING".equals(r.status())) return;
        decide(r.id(), "REVOKED", clock.instant());
        audit.record(me.userId(), me.deviceId(), "CHANNEL_ADMIN_INVITE_REVOKED", "channel", channelId.toString(), "SUCCESS", r.id().toString());
    }

    /** Only the owner; only to someone who is already an admin. The old owner stays on as an admin. */
    @Transactional
    public void transferOwnership(AuthenticatedUser me, UUID channelId, UUID userId) {
        Channel c = active(channelId);
        if (!me.userId().equals(c.getOwnerId())) throw ApiException.forbidden("Only the owner can transfer ownership.");
        if (userId == null || userId.equals(me.userId())) throw ApiException.badRequest("Choose one of the channel's admins.");
        ChannelEntities.Admin target = admins.findById(new ChannelEntities.MemberKey(channelId, userId)).orElse(null);
        if (target == null) throw ApiException.badRequest("Only an admin of this channel can become its owner. Invite them as an admin first.");
        Integer owned = jdbc.queryForObject("select count(*) from channel where owner_id = ? and deleted_at is null", Integer.class, userId);
        if (owned != null && owned >= ChannelService.MAX_OWNED) throw ApiException.badRequest("They already own " + ChannelService.MAX_OWNED + " channels.");
        Instant now = clock.instant();
        c.setOwnerId(userId, now);
        channels.save(c);
        target.role = "OWNER";
        admins.save(target);
        ChannelEntities.Admin old = admins.findById(new ChannelEntities.MemberKey(channelId, me.userId()))
                .orElseGet(() -> new ChannelEntities.Admin(channelId, me.userId(), "ADMIN", now));
        old.role = "ADMIN";
        admins.save(old);
        audit.record(me.userId(), me.deviceId(), "CHANNEL_OWNERSHIP_TRANSFERRED", "channel", channelId.toString(), "SUCCESS", userId.toString());
        events.publishEvent(new DomainEvents.PushRequested(userId, null, "channel.ownership", "cown:" + channelId + ":" + now.toEpochMilli(),
                Map.of("channelId", channelId.toString(), "channelName", c.getName(), "name", nz(name(me.userId()))), false, false));
    }

    @Override public String domain() { return "channel-admin-invites"; }

    @Override
    @Transactional
    public void eraseUserData(UUID userId) {
        jdbc.update("delete from channel_admin_invite where invitee_id = ? or inviter_id = ?", userId, userId);
    }

    // ------------------------------------------------------------------------------------------------------------

    private Row forInvitee(AuthenticatedUser me, UUID inviteId) {
        Row r = load(inviteId);
        if (!me.userId().equals(r.inviteeId())) throw ApiException.notFound("Invite");
        if (!"PENDING".equals(r.status())) throw ApiException.invalidState(switch (r.status()) {
            case "ACCEPTED" -> "You already accepted this invite.";
            case "DECLINED" -> "You declined this invite.";
            default -> "This invite is no longer valid.";
        });
        if (!r.expiresAt().isAfter(clock.instant())) {
            decide(r.id(), "EXPIRED", clock.instant());
            throw ApiException.invalidState("This invite has expired.");
        }
        return r;
    }

    private void decide(UUID id, String status, Instant now) {
        jdbc.update("update channel_admin_invite set status = ?, decided_at = ? where id = ?", status, Timestamp.from(now), id);
    }

    private Row load(UUID id) {
        return jdbc.query("select * from channel_admin_invite where id = ?", ROW, id).stream().findFirst().orElseThrow(() -> ApiException.notFound("Invite"));
    }

    private InviteView view(Row r, Channel c) {
        String status = "PENDING".equals(r.status()) && !r.expiresAt().isAfter(clock.instant()) ? "EXPIRED" : r.status();
        long followers = follows.countByChannelId(c.getId());
        return new InviteView(r.id(), c.getId(), c.getName(), c.getAvatarUpdatedAt(), followers, r.inviterId(), nz(name(r.inviterId())),
                r.inviteeId(), nz(name(r.inviteeId())), c.isDeleted() ? "REVOKED" : status, r.createdAt(), r.expiresAt());
    }

    private Channel active(UUID id) {
        Channel c = channels.findById(id).orElseThrow(() -> ApiException.notFound("Channel"));
        if (c.isDeleted()) throw ApiException.notFound("Channel");
        return c;
    }

    private String role(UUID channelId, UUID userId) {
        return admins.findById(new ChannelEntities.MemberKey(channelId, userId)).map(a -> a.role).orElse(null);
    }

    private String name(UUID userId) {
        return jdbc.query("select display_name from app_user where id = ?", (rs, i) -> rs.getString(1), userId).stream().findFirst().orElse(null);
    }

    private static String nz(String s) { return s == null ? "" : s; }
}
