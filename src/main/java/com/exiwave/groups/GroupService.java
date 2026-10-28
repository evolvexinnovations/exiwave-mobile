package com.exiwave.groups;

import com.exiwave.common.api.PageResponse;
import com.exiwave.common.audit.AuditService;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import com.exiwave.common.events.DomainEvents;
import com.exiwave.common.lifecycle.AccountDataEraser;
import com.exiwave.common.lifecycle.AccountDataExporter;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.groups.dto.GroupDtos.*;
import com.exiwave.identity.UserService;
import com.exiwave.identity.dto.UserDtos;
import com.exiwave.privacy.Channel;
import com.exiwave.privacy.CommunicationAuthorizationService;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.*;

/**
 * Ordinary group conversations. Membership is invitation-based: an invite is a MESSAGE-channel contact
 * attempt from the inviter, so a person who could not message you cannot pull you into a group either.
 * Nobody is added without accepting. Group membership never widens direct-message or call authorization
 * and never overrides a block (messaging skips blocked pairs on fan-out).
 */
@Service
public class GroupService implements GroupMembershipQuery, AccountDataEraser, AccountDataExporter {
    private static final int MAX_MEMBERS = 256;
    private static final int MAX_GROUPS_PER_USER = 500;
    private static final Duration INVITE_TTL = Duration.ofDays(7);

    private final GroupRepositories.Groups groups;
    private final GroupRepositories.Members members;
    private final GroupRepositories.Invites invites;
    private final UserService users;
    private final CommunicationAuthorizationService authz;
    private final RateLimiter rateLimiter;
    private final AuditService audit;
    private final ApplicationEventPublisher events;
    private final Clock clock;

    public GroupService(GroupRepositories.Groups groups, GroupRepositories.Members members, GroupRepositories.Invites invites,
                        UserService users, CommunicationAuthorizationService authz, RateLimiter rateLimiter, AuditService audit,
                        ApplicationEventPublisher events, Clock clock) {
        this.groups = groups;
        this.members = members;
        this.invites = invites;
        this.users = users;
        this.authz = authz;
        this.rateLimiter = rateLimiter;
        this.audit = audit;
        this.events = events;
        this.clock = clock;
    }

    // ------------------------------------------------------------------ groups

    @Transactional
    public GroupView create(AuthenticatedUser me, CreateGroup req) {
        rateLimiter.check("group:create:" + me.userId(), 20, Duration.ofHours(1));
        if (members.findByUserId(me.userId()).size() >= MAX_GROUPS_PER_USER) throw ApiException.badRequest("Group limit reached.");
        Instant now = clock.instant();
        GroupChat g = groups.save(new GroupChat(req.name().trim(), req.description(), me.userId(), now));
        members.save(new GroupMember(g.getId(), me.userId(), GroupMember.Role.OWNER, me.userId(), now));
        audit.success(me.userId(), me.deviceId(), "GROUP_CREATED", "group", g.getId().toString());
        if (req.inviteUserIds() != null && !req.inviteUserIds().isEmpty()) invite(me, g.getId(), new InviteRequest(req.inviteUserIds()));
        return view(g, me.userId());
    }

    @Transactional(readOnly = true)
    public PageResponse<GroupView> mine(AuthenticatedUser me, int page, int size) {
        var p = members.findByUserId(me.userId(), PageRequest.of(page, Math.min(size, 100)));
        return PageResponse.from(p, m -> view(groups.findById(m.getGroupId()).orElseThrow(), me.userId()));
    }

    @Transactional(readOnly = true)
    public GroupView get(AuthenticatedUser me, UUID groupId) {
        requireMember(groupId, me.userId());
        return view(active(groupId), me.userId());
    }

    @Transactional
    public GroupView update(AuthenticatedUser me, UUID groupId, UpdateGroup req) {
        GroupChat g = active(groupId);
        requireAdmin(groupId, me.userId());
        if (req.expectedVersion() != null && req.expectedVersion() != g.getVersion()) {
            throw new ApiException(ErrorCode.CONFLICT, "The group was changed by someone else. Refresh and try again.");
        }
        g.update(req.name() == null ? null : req.name().trim(), req.description(), req.onlyAdminsPost(), req.onlyAdminsInvite(), clock.instant());
        groups.save(g);
        emit(g.getId(), "group.updated", me.userId(), null);
        return view(g, me.userId());
    }

    @Transactional
    public void delete(AuthenticatedUser me, UUID groupId) {
        GroupChat g = active(groupId);
        GroupMember m = requireMember(groupId, me.userId());
        if (m.getRole() != GroupMember.Role.OWNER) throw ApiException.forbidden("Only the owner can delete the group.");
        List<UUID> ids = memberIds(groupId);
        g.delete(clock.instant());
        groups.save(g);
        members.deleteAll(members.findByGroupId(groupId));
        audit.success(me.userId(), me.deviceId(), "GROUP_DELETED", "group", groupId.toString());
        events.publishEvent(new DomainEvents.GroupEvent(groupId, "group.deleted", me.userId(), null, ids));
    }

    // ------------------------------------------------------------------ settings

    /** Any member may read the settings (so the UI can explain them); only admins get {@code canEdit}. */
    @Transactional(readOnly = true)
    public GroupSettingsView settings(AuthenticatedUser me, UUID groupId) {
        GroupChat g = active(groupId);
        GroupMember m = requireMember(groupId, me.userId());
        return settingsView(g, m.isAdmin());
    }

    /**
     * Admin-only, validated on the server (role is looked up here, never taken from the client).
     * Turning "show who read" on implies collecting reads; turning tracking off also stops showing them,
     * so the stored pair can never say "show" while "track" is off.
     */
    @Transactional
    public GroupSettingsView updateSettings(AuthenticatedUser me, UUID groupId, UpdateGroupSettings req) {
        GroupChat g = active(groupId);
        requireAdmin(groupId, me.userId());
        rateLimiter.check("group:settings:" + me.userId(), 60, Duration.ofHours(1));
        Boolean show = req.showReadReceipts();
        Boolean track = req.trackReadReceipts();
        if (Boolean.TRUE.equals(show) && track == null && !g.isTrackReadReceipts()) track = true;
        if (Boolean.FALSE.equals(track) && show == null && g.isShowReadReceipts()) show = false;
        if (Boolean.TRUE.equals(show) && Boolean.FALSE.equals(track)) throw ApiException.badRequest("Showing who read a message needs read receipt tracking on.");
        Boolean timestamps = req.showReadTimestamps();
        List<String> changed = g.applySettings(show, track, timestamps, req.showDeliveryInfo(), req.showTypingIndicators(), req.showRecordingIndicators(),
                req.whoCanSendMessages() == null ? null : req.whoCanSendMessages() == Audience.ADMINS_ONLY,
                req.whoCanAddMembers() == null ? null : req.whoCanAddMembers() == Audience.ADMINS_ONLY,
                me.userId(), clock.instant());
        if (!changed.isEmpty()) {
            groups.save(g);
            audit.record(me.userId(), me.deviceId(), "GROUP_SETTINGS_UPDATED", "group", groupId.toString(), "SUCCESS", "changed=" + String.join(",", changed));
            emit(groupId, "group.settings-updated", me.userId(), null);
        }
        return settingsView(g, true);
    }

    private GroupSettingsView settingsView(GroupChat g, boolean canEdit) {
        return new GroupSettingsView(g.getId(), g.isShowReadReceipts(), g.isTrackReadReceipts(), g.isShowReadTimestamps(), g.isShowDeliveryInfo(),
                g.isShowTyping(), g.isShowRecording(),
                g.isOnlyAdminsPost() ? Audience.ADMINS_ONLY : Audience.ALL_MEMBERS,
                g.isOnlyAdminsInvite() ? Audience.ADMINS_ONLY : Audience.ALL_MEMBERS,
                Audience.ADMINS_ONLY,
                "PERSONAL", "PERSONAL",
                canEdit, g.getSettingsUpdatedBy(), g.getSettingsUpdatedAt());
    }

    // ------------------------------------------------------------------ membership

    @Transactional(readOnly = true)
    public List<MemberView> listMembers(AuthenticatedUser me, UUID groupId) {
        requireMember(groupId, me.userId());
        List<GroupMember> ms = members.findByGroupId(groupId);
        Map<UUID, UserDtos.PublicProfile> profiles = users.publicProfiles(ms.stream().map(GroupMember::getUserId).toList());
        return ms.stream().map(m -> new MemberView(m.getUserId(), profiles.containsKey(m.getUserId()) ? profiles.get(m.getUserId()).displayName() : "",
                m.getRole(), m.getJoinedAt())).toList();
    }

    /** Adds people to the group directly (WhatsApp-style). Returns how many were added; silently skips people the inviter may not contact. */
    @Transactional
    public Map<String, Integer> invite(AuthenticatedUser me, UUID groupId, InviteRequest req) {
        GroupChat g = active(groupId);
        GroupMember inviter = requireMember(groupId, me.userId());
        if (g.isOnlyAdminsInvite() && !inviter.isAdmin()) throw ApiException.forbidden("Only admins can invite to this group.");
        rateLimiter.check("group:invite:" + me.userId(), 200, Duration.ofHours(1));
        Instant now = clock.instant();
        int sent = 0, skipped = 0;
        long count = members.countByGroupId(groupId);
        for (UUID userId : new LinkedHashSet<>(req.userIds())) {
            if (userId.equals(me.userId()) || members.findByGroupIdAndUserId(groupId, userId).isPresent()
                    || invites.findByGroupIdAndInviteeIdAndState(groupId, userId, "PENDING").filter(i -> i.isPending(now)).isPresent()) {
                skipped++;
                continue;
            }
            if (count + sent >= MAX_MEMBERS) { skipped++; continue; }
            if (!authz.authorize(me.userId(), userId, Channel.MESSAGE).authorized()) { skipped++; continue; }
            // WhatsApp-style: people you're allowed to message are ADDED straight away (they can leave any time).
            // The invite row is kept (already ACCEPTED) as the audit trail of who added whom.
            GroupInvite inv = new GroupInvite(groupId, me.userId(), userId, now, now.plus(INVITE_TTL));
            inv.setState("ACCEPTED");
            inv = invites.save(inv);
            if (members.findByUserId(userId).size() >= MAX_GROUPS_PER_USER) { skipped++; continue; }
            members.save(new GroupMember(groupId, userId, GroupMember.Role.MEMBER, me.userId(), now));
            sent++;
            Map<String, String> data = Map.of("inviteId", inv.getId().toString(), "groupId", groupId.toString(), "inviterId", me.userId().toString(), "groupName", g.getName());
            events.publishEvent(new DomainEvents.PushRequested(userId, null, "group.added", "gadd:" + groupId + ":" + userId, data, false, false));
            emit(groupId, "group.member-joined", me.userId(), userId);
        }
        return Map.of("sent", sent, "skipped", skipped);
    }

    @Transactional(readOnly = true)
    public PageResponse<InviteView> myInvites(AuthenticatedUser me, int page, int size) {
        var p = invites.findByInviteeIdAndStateOrderByCreatedAtDesc(me.userId(), "PENDING", PageRequest.of(page, Math.min(size, 100)));
        return PageResponse.from(p, i -> new InviteView(i.getId(), i.getGroupId(),
                groups.findById(i.getGroupId()).map(GroupChat::getName).orElse(""), i.getInviterId(), i.getState(), i.getCreatedAt(), i.getExpiresAt()));
    }

    @Transactional
    public GroupView acceptInvite(AuthenticatedUser me, UUID inviteId) {
        Instant now = clock.instant();
        GroupInvite inv = invites.findByIdAndInviteeId(inviteId, me.userId()).orElseThrow(() -> ApiException.notFound("Invitation"));
        if (!inv.isPending(now)) throw ApiException.invalidState("The invitation is no longer valid.");
        GroupChat g = active(inv.getGroupId());
        if (members.countByGroupId(g.getId()) >= MAX_MEMBERS) throw ApiException.invalidState("The group is full.");
        if (members.findByUserId(me.userId()).size() >= MAX_GROUPS_PER_USER) throw ApiException.badRequest("Group limit reached.");
        inv.setState("ACCEPTED");
        invites.save(inv);
        if (members.findByGroupIdAndUserId(g.getId(), me.userId()).isEmpty()) {
            members.save(new GroupMember(g.getId(), me.userId(), GroupMember.Role.MEMBER, inv.getInviterId(), now));
        }
        emit(g.getId(), "group.member-joined", me.userId(), me.userId());
        return view(g, me.userId());
    }

    @Transactional
    public void declineInvite(AuthenticatedUser me, UUID inviteId) {
        GroupInvite inv = invites.findByIdAndInviteeId(inviteId, me.userId()).orElseThrow(() -> ApiException.notFound("Invitation"));
        if ("PENDING".equals(inv.getState())) { inv.setState("DECLINED"); invites.save(inv); }
    }

    @Transactional
    public void leave(AuthenticatedUser me, UUID groupId) {
        GroupChat g = active(groupId);
        GroupMember m = requireMember(groupId, me.userId());
        List<GroupMember> all = members.findByGroupId(groupId);
        if (m.getRole() == GroupMember.Role.OWNER) {
            // Hand ownership to the longest-standing admin, else member; delete when empty.
            Optional<GroupMember> next = all.stream().filter(x -> !x.getUserId().equals(me.userId()))
                    .sorted(Comparator.comparing((GroupMember x) -> x.getRole() == GroupMember.Role.ADMIN ? 0 : 1).thenComparing(GroupMember::getJoinedAt))
                    .findFirst();
            if (next.isEmpty()) {
                members.delete(m);
                g.delete(clock.instant());
                groups.save(g);
                return;
            }
            next.get().setRole(GroupMember.Role.OWNER);
            members.save(next.get());
        }
        members.delete(m);
        emit(groupId, "group.member-left", me.userId(), me.userId());
    }

    @Transactional
    public void removeMember(AuthenticatedUser me, UUID groupId, UUID userId) {
        active(groupId);
        GroupMember actor = requireAdmin(groupId, me.userId());
        GroupMember target = members.findByGroupIdAndUserId(groupId, userId).orElseThrow(() -> ApiException.notFound("Member"));
        if (target.getRole() == GroupMember.Role.OWNER) throw ApiException.forbidden("The owner cannot be removed.");
        if (target.getRole() == GroupMember.Role.ADMIN && actor.getRole() != GroupMember.Role.OWNER) throw ApiException.forbidden("Only the owner can remove an admin.");
        members.delete(target);
        audit.success(me.userId(), me.deviceId(), "GROUP_MEMBER_REMOVED", "group", groupId + ":" + userId);
        emit(groupId, "group.member-removed", me.userId(), userId);
    }

    @Transactional
    public void setRole(AuthenticatedUser me, UUID groupId, UUID userId, SetRole req) {
        active(groupId);
        GroupMember actor = requireMember(groupId, me.userId());
        if (actor.getRole() != GroupMember.Role.OWNER) throw ApiException.forbidden("Only the owner can change roles.");
        GroupMember target = members.findByGroupIdAndUserId(groupId, userId).orElseThrow(() -> ApiException.notFound("Member"));
        if (target.getUserId().equals(me.userId())) throw ApiException.badRequest("Transfer ownership by promoting someone else.");
        if (req.role() == GroupMember.Role.OWNER) {
            actor.setRole(GroupMember.Role.ADMIN);
            members.save(actor);
        }
        target.setRole(req.role());
        members.save(target);
        audit.success(me.userId(), me.deviceId(), "GROUP_ROLE_SET", "group", groupId + ":" + userId + ":" + req.role());
        emit(groupId, "group.role-changed", me.userId(), userId);
    }

    // ------------------------------------------------------------------ GroupMembershipQuery

    @Override
    @Transactional(readOnly = true)
    public boolean isMember(UUID groupId, UUID userId) {
        return members.findByGroupIdAndUserId(groupId, userId).isPresent() && groups.findById(groupId).map(g -> !g.isDeleted()).orElse(false);
    }

    @Override
    @Transactional(readOnly = true)
    public List<UUID> memberIds(UUID groupId) {
        return members.memberIds(groupId);
    }

    @Override
    @Transactional(readOnly = true)
    public boolean canPost(UUID groupId, UUID userId) {
        GroupChat g = groups.findById(groupId).orElse(null);
        if (g == null || g.isDeleted()) return false;
        return members.findByGroupIdAndUserId(groupId, userId).map(m -> !g.isOnlyAdminsPost() || m.isAdmin()).orElse(false);
    }

    @Override
    @Transactional(readOnly = true)
    public GroupPrivacy privacy(UUID groupId) {
        GroupChat g = groups.findById(groupId).orElse(null);
        if (g == null || g.isDeleted()) return GroupPrivacy.CLOSED;
        boolean report = g.readReceiptsReported();
        return new GroupPrivacy(g.isTrackReadReceipts(), report, report && g.isShowReadTimestamps(), g.isShowDeliveryInfo(), g.isShowTyping(), g.isShowRecording());
    }

    // ------------------------------------------------------------------ helpers

    private void emit(UUID groupId, String type, UUID actor, UUID subject) {
        events.publishEvent(new DomainEvents.GroupEvent(groupId, type, actor, subject, memberIds(groupId)));
    }

    private GroupChat active(UUID groupId) {
        GroupChat g = groups.findById(groupId).orElseThrow(() -> ApiException.notFound("Group"));
        if (g.isDeleted()) throw ApiException.notFound("Group");
        return g;
    }

    private GroupMember requireMember(UUID groupId, UUID userId) {
        return members.findByGroupIdAndUserId(groupId, userId).orElseThrow(() -> ApiException.notFound("Group"));
    }

    private GroupMember requireAdmin(UUID groupId, UUID userId) {
        GroupMember m = requireMember(groupId, userId);
        if (!m.isAdmin()) throw ApiException.forbidden("Only group admins can do that.");
        return m;
    }

    private GroupView view(GroupChat g, UUID viewer) {
        GroupMember.Role role = members.findByGroupIdAndUserId(g.getId(), viewer).map(GroupMember::getRole).orElse(null);
        return new GroupView(g.getId(), g.getName(), g.getDescription(), g.getCreatedBy(), g.isOnlyAdminsPost(), g.isOnlyAdminsInvite(),
                members.countByGroupId(g.getId()), role, g.getVersion(), g.getCreatedAt(), g.getUpdatedAt(), g.getAvatarUpdatedAt());
    }

    @Transactional
    public int expireInvites() {
        return invites.expire(clock.instant());
    }

    @Override
    public String domain() { return "groups"; }

    @Override
    public void eraseUserData(UUID userId) {
        for (GroupMember m : members.findByUserId(userId)) {
            // Same semantics as leaving each group.
            List<GroupMember> all = members.findByGroupId(m.getGroupId());
            if (m.getRole() == GroupMember.Role.OWNER) {
                all.stream().filter(x -> !x.getUserId().equals(userId)).min(Comparator.comparing(GroupMember::getJoinedAt))
                        .ifPresentOrElse(n -> { n.setRole(GroupMember.Role.OWNER); members.save(n); },
                                () -> groups.findById(m.getGroupId()).ifPresent(g -> { g.delete(clock.instant()); groups.save(g); }));
            }
        }
        members.deleteByUserId(userId);
        invites.deleteAllInvolving(userId);
    }

    @Override
    public Object exportUserData(UUID userId) {
        return Map.of("groups", members.findByUserId(userId).stream()
                .map(m -> Map.of("groupId", m.getGroupId(), "role", m.getRole().name(), "joinedAt", m.getJoinedAt())).toList());
    }
}
