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
import com.exiwave.identity.ProfilePrivacyService;
import com.exiwave.identity.UserService;
import com.exiwave.identity.dto.UserDtos;
import com.exiwave.privacy.Channel;
import com.exiwave.privacy.CommunicationAuthorizationService;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;
import java.security.SecureRandom;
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
    private static final int MAX_MEMBERS = 1024;
    private static final int MAX_GROUPS_PER_USER = 500;
    private static final Duration INVITE_TTL = Duration.ofDays(7);
    static final String MANAGED = "This is the circle's announcement group. Manage members in the circle.";

    private final GroupRepositories.Groups groups;
    private final GroupRepositories.Members members;
    private final GroupRepositories.Invites invites;
    private final UserService users;
    private final CommunicationAuthorizationService authz;
    private final RateLimiter rateLimiter;
    private final AuditService audit;
    private final ApplicationEventPublisher events;
    private final Clock clock;
    private final GroupRepositories.InviteLinks links;
    private final GroupRepositories.JoinRequests requests;
    private final ProfilePrivacyService profilePrivacy;
    private final String inviteBaseUrl;
    private GroupRepositories.GroupAvatars groupAvatars;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void setGroupAvatars(GroupRepositories.GroupAvatars groupAvatars) { this.groupAvatars = groupAvatars; }
    private static final SecureRandom RANDOM = new SecureRandom();

    // Admin Console → ExiWave App (4 Dec): app-wide switches. Optional so tests building this by hand still work.
    private com.exiwave.appadmin.FeatureSwitches features;
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void setFeatureSwitches(com.exiwave.appadmin.FeatureSwitches features) { this.features = features; }

    public GroupService(GroupRepositories.Groups groups, GroupRepositories.Members members, GroupRepositories.Invites invites,
                        UserService users, CommunicationAuthorizationService authz, RateLimiter rateLimiter, AuditService audit,
                        ApplicationEventPublisher events, Clock clock,
                        GroupRepositories.InviteLinks links, GroupRepositories.JoinRequests requests, ProfilePrivacyService profilePrivacy,
                        @Value("${exiwave.groups.invite-base-url:https://www.exiwave.org/g/}") String inviteBaseUrl) {
        this.links = links;
        this.requests = requests;
        this.profilePrivacy = profilePrivacy;
        this.inviteBaseUrl = inviteBaseUrl;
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
        if (features != null) features.require("GROUP_CREATE");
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
        if (g.isCommunityManaged() && (Boolean.FALSE.equals(req.onlyAdminsPost()) || Boolean.FALSE.equals(req.onlyAdminsInvite()))) throw ApiException.invalidState(MANAGED);
        // 5 Dec (owner): say WHAT changed, so every member's chat shows "X changed the group name to …" (and refreshes).
        java.util.List<java.util.Map<String, String>> changes = GroupChanges.of(g, req.name() == null ? null : req.name().trim(), req.description(), req.onlyAdminsPost(), req.onlyAdminsInvite());
        g.update(req.name() == null ? null : req.name().trim(), req.description(), req.onlyAdminsPost(), req.onlyAdminsInvite(), clock.instant());
        groups.save(g);
        if (changes.isEmpty()) emit(g.getId(), "group.updated", me.userId(), null);
        else for (java.util.Map<String, String> d : changes) events.publishEvent(new DomainEvents.GroupEvent(g.getId(), "group.updated", me.userId(), null, memberIds(g.getId()), d));
        return view(g, me.userId());
    }

    @Transactional
    public void delete(AuthenticatedUser me, UUID groupId) {
        GroupChat g = active(groupId);
        GroupMember m = requireMember(groupId, me.userId());
        if (m.getRole() != GroupMember.Role.OWNER) throw ApiException.forbidden("Only the owner can delete the group.");
        if (g.isCommunityManaged()) throw ApiException.invalidState(MANAGED);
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
        if (g.isCommunityManaged() && (req.whoCanSendMessages() == Audience.ALL_MEMBERS || req.whoCanAddMembers() == Audience.ALL_MEMBERS
                || Boolean.TRUE.equals(req.joinApproval()))) throw ApiException.invalidState(MANAGED);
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
        if (g.setJoinApproval(req.joinApproval(), me.userId(), clock.instant())) {
            changed = new ArrayList<>(changed);
            changed.add("joinApproval");
            // Turning approval off lets everyone who was waiting in.
            if (Boolean.FALSE.equals(req.joinApproval())) {
                for (GroupJoinRequest r : requests.findByGroupIdAndStateOrderByCreatedAtAsc(groupId, "PENDING")) approveInternal(g, r, me.userId());
            }
        }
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
                canEdit, g.getSettingsUpdatedBy(), g.getSettingsUpdatedAt(),
                g.isJoinApproval(), canEdit && requests != null ? requests.countByGroupIdAndState(g.getId(), "PENDING") : 0);
    }

    // ------------------------------------------------------------------ membership

    @Transactional(readOnly = true)
    public List<MemberView> listMembers(AuthenticatedUser me, UUID groupId) {
        GroupMember viewer = requireMember(groupId, me.userId());
        List<GroupMember> ms = members.findByGroupId(groupId);
        // A community's announcement group mirrors the whole community, so the same rule applies: only its admins see
        // every member. Members can't post there (admins only), so their apps never need the others' device keys.
        if (active(groupId).isCommunityManaged() && !viewer.isAdmin())
            ms = ms.stream().filter(m -> m.isAdmin() || m.getUserId().equals(me.userId())).toList();
        Map<UUID, UserDtos.PublicProfile> profiles = users.publicProfiles(ms.stream().map(GroupMember::getUserId).toList());
        return ms.stream().map(m -> new MemberView(m.getUserId(), profiles.containsKey(m.getUserId()) ? profiles.get(m.getUserId()).displayName() : "",
                m.getRole(), m.getJoinedAt())).toList();
    }

    /** Adds people to the group directly (WhatsApp-style). Returns how many were added; silently skips people the inviter may not contact. */
    @Transactional
    public Map<String, Integer> invite(AuthenticatedUser me, UUID groupId, InviteRequest req) {
        GroupChat g = active(groupId);
        GroupMember inviter = requireMember(groupId, me.userId());
        if (g.isCommunityManaged()) throw ApiException.invalidState(MANAGED);
        if (g.isOnlyAdminsInvite() && !inviter.isAdmin()) throw ApiException.forbidden("Only admins can invite to this group.");
        rateLimiter.check("group:invite:" + me.userId(), 200, Duration.ofHours(1));
        Instant now = clock.instant();
        int sent = 0, skipped = 0, invited = 0;
        long count = members.countByGroupId(groupId);
        for (UUID userId : new LinkedHashSet<>(req.userIds())) {
            // 15 Dec (tester TC5): the official ExiWave updates account only broadcasts; it never joins a group.
            if (com.exiwave.official.OfficialAccount.USER_ID.equals(userId)) { skipped++; continue; }
            if (userId.equals(me.userId()) || members.findByGroupIdAndUserId(groupId, userId).isPresent()
                    || invites.findByGroupIdAndInviteeIdAndState(groupId, userId, "PENDING").filter(i -> i.isPending(now)).isPresent()) {
                skipped++;
                continue;
            }
            if (count + sent >= MAX_MEMBERS) { skipped++; continue; }
            // 12 Dec: a group feature - Timer Rules (one-to-one only) don't stop anyone being added.
            if (!authz.authorizeForGroup(me.userId(), userId, Channel.MESSAGE).authorized()) { skipped++; continue; }
            // "Who can add me to groups": when they don't allow this person to add them, send a private
            // invite they can accept from their chats list instead (WhatsApp behaviour).
            if (profilePrivacy != null && !profilePrivacy.canAddToGroups(userId, me.userId())) {
                GroupInvite pending = invites.save(new GroupInvite(groupId, me.userId(), userId, now, now.plus(INVITE_TTL)));
                invited++;
                Map<String, String> idata = Map.of("inviteId", pending.getId().toString(), "groupId", groupId.toString(), "inviterId", me.userId().toString(), "groupName", g.getName());
                events.publishEvent(new DomainEvents.PushRequested(userId, null, "group.invited", "ginv:" + groupId + ":" + userId, idata, false, false));
                continue;
            }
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
        return Map.of("sent", sent, "skipped", skipped, "invited", invited);
    }

    @Transactional
    public PageResponse<InviteView> myInvites(AuthenticatedUser me, int page, int size) { return myInvites(me, false, page, size); }

    /** 23 Dec (Group settings → Group invites): Pending, or Past (joined / declined / withdrawn). */
    @Transactional
    public PageResponse<InviteView> myInvites(AuthenticatedUser me, boolean past, int page, int size) {
        var p = past ? invites.findByInviteeIdAndStateNotOrderByCreatedAtDesc(me.userId(), "PENDING", PageRequest.of(page, Math.min(size, 100)))
                : invites.findByInviteeIdAndStateOrderByCreatedAtDesc(me.userId(), "PENDING", PageRequest.of(page, Math.min(size, 100)));
        // 30 Dec (tester row 13): a pending invitation for a group I'm already in (joined another way, or a second invite)
        // is settled as ACCEPTED here, so Join / Decline never stay on screen after joining.
        if (!past) {
            var stale = p.getContent().stream().filter(i -> members.findByGroupIdAndUserId(i.getGroupId(), me.userId()).isPresent()).toList();
            if (!stale.isEmpty()) {
                stale.forEach(i -> { i.setState("ACCEPTED"); invites.save(i); });
                p = invites.findByInviteeIdAndStateOrderByCreatedAtDesc(me.userId(), "PENDING", PageRequest.of(page, Math.min(size, 100)));
            }
        }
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
        // 30 Dec (tester row 13): any other pending invitation to the same group is settled too.
        invites.findByInviteeIdAndStateOrderByCreatedAtDesc(me.userId(), "PENDING", PageRequest.of(0, 100)).getContent().stream()
                .filter(o -> o.getGroupId().equals(g.getId()) && !o.getId().equals(inv.getId())).forEach(o -> { o.setState("ACCEPTED"); invites.save(o); });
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
        if (g.isCommunityManaged()) throw ApiException.invalidState("Leave the circle to stop getting its announcements. You can mute them instead.");
        List<GroupMember> all = members.findByGroupId(groupId);
        UUID newOwner = null;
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
            newOwner = next.get().getUserId();
        }
        members.delete(m);
        // WhatsApp: leaving is quiet — only the admins (and your own devices) are told, not every member.
        List<UUID> told = new ArrayList<>(members.findByGroupId(groupId).stream().filter(GroupMember::isAdmin).map(GroupMember::getUserId).toList());
        told.add(me.userId());
        // The member who just became owner (when the owner left) must learn it too, even if they weren't an admin.
        if (newOwner != null && !told.contains(newOwner)) told.add(newOwner);
        events.publishEvent(new DomainEvents.GroupEvent(groupId, "group.member-left", me.userId(), me.userId(), told));
    }

    @Transactional
    public void removeMember(AuthenticatedUser me, UUID groupId, UUID userId) {
        GroupChat managed = active(groupId);
        if (managed.isCommunityManaged()) throw ApiException.invalidState(MANAGED);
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
        if (active(groupId).isCommunityManaged()) throw ApiException.invalidState(MANAGED);
        GroupMember actor = requireAdmin(groupId, me.userId());
        GroupMember target = members.findByGroupIdAndUserId(groupId, userId).orElseThrow(() -> ApiException.notFound("Member"));
        if (target.getUserId().equals(me.userId())) throw ApiException.badRequest("Transfer ownership by promoting someone else.");
        // 30 Dec (owner: "if I make person B admin, B should not be able to make a member of the group admin"): only the
        // owner makes admins (this replaces the 8 Dec rule that let any admin promote members). Ownership transfer and
        // demoting an admin were owner-only already.
        if (actor.getRole() != GroupMember.Role.OWNER) throw ApiException.forbidden("Only the group's owner can make admins.");
        if (req.role() == GroupMember.Role.OWNER) {
            actor.setRole(GroupMember.Role.ADMIN);
            members.save(actor);
        }
        target.setRole(req.role());
        members.save(target);
        audit.success(me.userId(), me.deviceId(), "GROUP_ROLE_SET", "group", groupId + ":" + userId + ":" + req.role());
        emit(groupId, "group.role-changed", me.userId(), userId);
    }

    // ------------------------------------------------------------------ invite links & join requests

    /** The group's link (created on first ask). Members may see it unless only admins may add people. */
    @Transactional
    public InviteLinkView inviteLink(AuthenticatedUser me, UUID groupId) {
        GroupChat g = active(groupId);
        GroupMember m = requireMember(groupId, me.userId());
        if (g.isCommunityManaged()) throw ApiException.invalidState(MANAGED);
        if (g.isOnlyAdminsInvite() && !m.isAdmin()) throw ApiException.forbidden("Only admins can share this group's link.");
        GroupInviteLink link = links.findById(groupId).orElseGet(() -> links.save(new GroupInviteLink(groupId, newToken(), me.userId(), clock.instant())));
        return linkView(link);
    }

    /** Reset the link: the old one stops working at once. Admins only. */
    @Transactional
    public InviteLinkView resetInviteLink(AuthenticatedUser me, UUID groupId) {
        if (active(groupId).isCommunityManaged()) throw ApiException.invalidState(MANAGED);
        requireAdmin(groupId, me.userId());
        rateLimiter.check("group:link:" + me.userId(), 30, Duration.ofHours(1));
        Instant now = clock.instant();
        GroupInviteLink link = links.findById(groupId).orElse(null);
        if (link == null) link = new GroupInviteLink(groupId, newToken(), me.userId(), now);
        else link.reset(newToken(), me.userId(), now);
        audit.success(me.userId(), me.deviceId(), "GROUP_LINK_RESET", "group", groupId.toString());
        return linkView(links.save(link));
    }

    @Transactional(readOnly = true)
    public GroupPreview preview(AuthenticatedUser me, String token) {
        rateLimiter.check("group:preview:" + me.userId(), 120, Duration.ofHours(1));
        GroupChat g = byToken(token);
        boolean member = members.findByGroupIdAndUserId(g.getId(), me.userId()).isPresent();
        boolean pending = requests.findByGroupIdAndUserIdAndState(g.getId(), me.userId(), "PENDING").isPresent();
        return new GroupPreview(g.getId(), g.getName(), g.getDescription(), members.countByGroupId(g.getId()), g.getAvatarUpdatedAt(),
                g.isJoinApproval(), member, pending);
    }

    /** The invite page on the website (no login): rate-limited per address, so tokens can't be guessed in bulk. */
    @Transactional(readOnly = true)
    public PublicGroupPreview publicPreview(String token, String clientAddress) {
        rateLimiter.check("group:preview:ip:" + (clientAddress == null ? "?" : clientAddress), 60, Duration.ofHours(1));
        GroupChat g = byToken(token);
        return new PublicGroupPreview(g.getName(), members.countByGroupId(g.getId()), g.isJoinApproval());
    }

    /** Join through a link: straight in, or a request when the group approves new members. */
    @Transactional
    public JoinResult join(AuthenticatedUser me, String token) {
        rateLimiter.check("group:join:" + me.userId(), 60, Duration.ofHours(1));
        GroupChat g = byToken(token);
        if (members.findByGroupIdAndUserId(g.getId(), me.userId()).isPresent()) return new JoinResult("JOINED", view(g, me.userId()));
        if (members.countByGroupId(g.getId()) >= MAX_MEMBERS) throw ApiException.invalidState("The group is full.");
        if (members.findByUserId(me.userId()).size() >= MAX_GROUPS_PER_USER) throw ApiException.badRequest("Group limit reached.");
        Instant now = clock.instant();
        if (g.isJoinApproval()) {
            if (requests.findByGroupIdAndUserIdAndState(g.getId(), me.userId(), "PENDING").isEmpty()) {
                requests.save(new GroupJoinRequest(g.getId(), me.userId(), now));
                List<UUID> admins = members.findByGroupId(g.getId()).stream().filter(GroupMember::isAdmin).map(GroupMember::getUserId).toList();
                events.publishEvent(new DomainEvents.GroupEvent(g.getId(), "group.join-requested", me.userId(), me.userId(), admins));
                for (UUID a : admins) events.publishEvent(new DomainEvents.PushRequested(a, null, "group.join-requested", "gjr:" + g.getId() + ":" + me.userId(),
                        Map.of("groupId", g.getId().toString(), "groupName", g.getName(), "userId", me.userId().toString()), false, false));
            }
            return new JoinResult("REQUESTED", null);
        }
        GroupInviteLink link = links.findByToken(token).orElseThrow();
        members.save(new GroupMember(g.getId(), me.userId(), GroupMember.Role.MEMBER, link.getCreatedBy(), now));
        audit.success(me.userId(), me.deviceId(), "GROUP_JOINED_BY_LINK", "group", g.getId().toString());
        emit(g.getId(), "group.member-joined", me.userId(), me.userId());
        return new JoinResult("JOINED", view(g, me.userId()));
    }

    /** Withdraw my own pending request. */
    @Transactional
    public void cancelJoinRequest(AuthenticatedUser me, String token) {
        GroupChat g = byToken(token);
        requests.findByGroupIdAndUserIdAndState(g.getId(), me.userId(), "PENDING").ifPresent(r -> { r.decide("CANCELLED", me.userId(), clock.instant()); requests.save(r); });
    }

    @Transactional(readOnly = true)
    public List<JoinRequestView> joinRequests(AuthenticatedUser me, UUID groupId) {
        active(groupId);
        requireAdmin(groupId, me.userId());
        List<GroupJoinRequest> rs = requests.findByGroupIdAndStateOrderByCreatedAtAsc(groupId, "PENDING");
        Map<UUID, UserDtos.PublicProfile> profiles = users.publicProfiles(rs.stream().map(GroupJoinRequest::getUserId).toList());
        return rs.stream().map(r -> new JoinRequestView(r.getUserId(), profiles.containsKey(r.getUserId()) ? profiles.get(r.getUserId()).displayName() : "", r.getCreatedAt())).toList();
    }

    @Transactional
    public void decideJoinRequest(AuthenticatedUser me, UUID groupId, UUID userId, boolean approve) {
        GroupChat g = active(groupId);
        requireAdmin(groupId, me.userId());
        GroupJoinRequest r = requests.findByGroupIdAndUserIdAndState(groupId, userId, "PENDING").orElseThrow(() -> ApiException.notFound("Request"));
        if (approve) {
            if (members.countByGroupId(groupId) >= MAX_MEMBERS) throw ApiException.invalidState("The group is full.");
            approveInternal(g, r, me.userId());
        } else {
            r.decide("REJECTED", me.userId(), clock.instant());
            requests.save(r);
        }
        audit.success(me.userId(), me.deviceId(), approve ? "GROUP_REQUEST_APPROVED" : "GROUP_REQUEST_REJECTED", "group", groupId + ":" + userId);
    }

    private void approveInternal(GroupChat g, GroupJoinRequest r, UUID by) {
        Instant now = clock.instant();
        r.decide("APPROVED", by, now);
        requests.save(r);
        if (members.findByGroupIdAndUserId(g.getId(), r.getUserId()).isEmpty() && members.countByGroupId(g.getId()) < MAX_MEMBERS) {
            members.save(new GroupMember(g.getId(), r.getUserId(), GroupMember.Role.MEMBER, by, now));
            emit(g.getId(), "group.member-joined", by, r.getUserId());
            events.publishEvent(new DomainEvents.PushRequested(r.getUserId(), null, "group.added", "gadd:" + g.getId() + ":" + r.getUserId(),
                    Map.of("groupId", g.getId().toString(), "inviterId", by.toString(), "groupName", g.getName()), false, false));
        }
    }

    private GroupChat byToken(String token) {
        if (token == null || token.length() < 10 || token.length() > 40) throw ApiException.notFound("Invite link");
        GroupInviteLink link = links.findByToken(token).orElseThrow(() -> ApiException.notFound("Invite link"));
        return active(link.getGroupId());
    }

    private InviteLinkView linkView(GroupInviteLink l) {
        return new InviteLinkView(l.getGroupId(), l.getToken(), inviteBaseUrl + l.getToken(), l.getCreatedAt());
    }

    private static String newToken() {
        byte[] b = new byte[18];
        RANDOM.nextBytes(b);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(b); // 24 url-safe chars
    }

    // ------------------------------------------------------------------ community announcement groups
    // Membership is driven by CircleService (join / leave / remove / role change); the member-facing
    // endpoints above refuse to change it directly. Circles cap at 500 members, below MAX_MEMBERS.

    /** Creates the announcement group for a community, with {@code ownerId} as its owner. */
    @Transactional
    public UUID createAnnouncementGroup(UUID communityId, String communityName, UUID ownerId) {
        Instant now = clock.instant();
        String name = communityName == null || communityName.isBlank() ? "Announcements" : communityName.trim();
        GroupChat g = groups.save(GroupChat.announcements(communityId, name.length() > 100 ? name.substring(0, 100) : name, ownerId, now));
        members.save(new GroupMember(g.getId(), ownerId, GroupMember.Role.OWNER, ownerId, now));
        emit(g.getId(), "group.member-joined", ownerId, ownerId);
        return g.getId();
    }

    /**
     * Mirror one community member into the announcement group: {@code role} null removes them, otherwise
     * they are added (or their role updated). Never fails the community action: someone already in the
     * maximum number of groups is simply not added.
     */
    @Transactional
    public void syncCommunityMember(UUID groupId, UUID userId, GroupMember.Role role, UUID actor) {
        GroupChat g = groups.findById(groupId).filter(x -> !x.isDeleted() && x.isCommunityManaged()).orElse(null);
        if (g == null) return;
        Optional<GroupMember> existing = members.findByGroupIdAndUserId(groupId, userId);
        if (role == null) {
            if (existing.isEmpty()) return;
            members.delete(existing.get());
            List<UUID> told = new ArrayList<>(members.findByGroupId(groupId).stream().filter(GroupMember::isAdmin).map(GroupMember::getUserId).toList());
            told.add(userId);
            events.publishEvent(new DomainEvents.GroupEvent(groupId, "group.member-left", actor, userId, told));
            return;
        }
        if (existing.isPresent()) {
            if (existing.get().getRole() != role) {
                existing.get().setRole(role);
                members.save(existing.get());
                emitToAdmins(groupId, "group.role-changed", actor, userId);
            }
            return;
        }
        if (members.countByGroupId(groupId) >= MAX_MEMBERS || members.findByUserId(userId).size() >= MAX_GROUPS_PER_USER) return;
        members.save(new GroupMember(groupId, userId, role, actor, clock.instant()));
        emitToAdmins(groupId, "group.member-joined", actor, userId);
    }

    // ------------------------------------------------------------------ groups inside a community (CommunityGroupService)

    /** A group that can be added to a community: exists, not deleted, not an announcement group. Its name, size and photo. */
    @Transactional(readOnly = true)
    public Optional<CommunityGroupInfo> communityGroupInfo(UUID groupId, UUID viewer) {
        return groups.findById(groupId).filter(g -> !g.isDeleted() && !g.isCommunityManaged())
                .map(g -> new CommunityGroupInfo(g.getId(), g.getName(), members.countByGroupId(g.getId()),
                        viewer != null && members.findByGroupIdAndUserId(g.getId(), viewer).isPresent(), g.getAvatarUpdatedAt(),
                        g.getDescription(), g.isJoinApproval(),
                        viewer != null && requests.findByGroupIdAndUserIdAndState(g.getId(), viewer, "PENDING").isPresent(),
                        viewer != null && members.findByGroupIdAndUserId(g.getId(), viewer).map(GroupMember::isAdmin).orElse(false)));
    }
    public record CommunityGroupInfo(UUID groupId, String name, long memberCount, boolean member, Instant avatarUpdatedAt,
                                     String description, boolean joinApproval, boolean requested, boolean admin) {}

    /** The group's photo for a community member who isn't in the group yet (the Groups tab). The caller checks the community. */
    @Transactional(readOnly = true)
    public Optional<GroupAvatar> communityGroupAvatar(UUID groupId) {
        return groups.findById(groupId).filter(g -> !g.isDeleted() && !g.isCommunityManaged() && g.getAvatarUpdatedAt() != null)
                .flatMap(g -> groupAvatars == null ? Optional.empty() : groupAvatars.findById(groupId));
    }

    /** Whether this person is the group's owner or an admin. */
    @Transactional(readOnly = true)
    public boolean isGroupAdmin(UUID groupId, UUID userId) {
        return members.findByGroupIdAndUserId(groupId, userId).map(GroupMember::isAdmin).orElse(false);
    }

    /**
     * A community member joins one of the community's groups (WhatsApp Communities: members can join the
     * community's groups without an invitation). Same limits as any join; already a member = no-op.
     */
    @Transactional
    public String joinFromCommunity(UUID groupId, UUID userId) {
        GroupChat g = groups.findById(groupId).filter(x -> !x.isDeleted() && !x.isCommunityManaged())
                .orElseThrow(() -> ApiException.notFound("Group"));
        if (members.findByGroupIdAndUserId(groupId, userId).isPresent()) return "JOINED";
        if (members.countByGroupId(groupId) >= MAX_MEMBERS) throw ApiException.invalidState("This group is full.");
        if (members.findByUserId(userId).size() >= MAX_GROUPS_PER_USER) throw ApiException.invalidState("You're in the maximum number of groups.");
        Instant now = clock.instant();
        // A group that approves new members stays that way inside a community: the join becomes a request.
        if (g.isJoinApproval()) {
            if (requests.findByGroupIdAndUserIdAndState(groupId, userId, "PENDING").isEmpty()) {
                requests.save(new GroupJoinRequest(groupId, userId, now));
                List<UUID> admins = members.findByGroupId(groupId).stream().filter(GroupMember::isAdmin).map(GroupMember::getUserId).toList();
                events.publishEvent(new DomainEvents.GroupEvent(groupId, "group.join-requested", userId, userId, admins));
                for (UUID a : admins) events.publishEvent(new DomainEvents.PushRequested(a, null, "group.join-requested", "gjr:" + groupId + ":" + userId,
                        Map.of("groupId", groupId.toString(), "groupName", g.getName(), "userId", userId.toString()), false, false));
            }
            return "REQUESTED";
        }
        members.save(new GroupMember(g.getId(), userId, GroupMember.Role.MEMBER, userId, now));
        emit(groupId, "group.member-joined", userId, userId);
        return "JOINED";
    }

    /** Announcement-group membership changes go to its admins and the person concerned only (members don't see who joins). */
    private void emitToAdmins(UUID groupId, String type, UUID actor, UUID subject) {
        List<UUID> told = new ArrayList<>(members.findByGroupId(groupId).stream().filter(GroupMember::isAdmin).map(GroupMember::getUserId).toList());
        if (subject != null && !told.contains(subject)) told.add(subject);
        events.publishEvent(new DomainEvents.GroupEvent(groupId, type, actor, subject, told));
    }

    /** The community was deleted: its announcement group goes with it. */
    @Transactional
    public void deleteAnnouncementGroup(UUID groupId, UUID actor) {
        GroupChat g = groups.findById(groupId).filter(x -> !x.isDeleted() && x.isCommunityManaged()).orElse(null);
        if (g == null) return;
        List<UUID> ids = memberIds(groupId);
        g.delete(clock.instant());
        groups.save(g);
        members.deleteAll(members.findByGroupId(groupId));
        events.publishEvent(new DomainEvents.GroupEvent(groupId, "group.deleted", actor, null, ids));
    }

    /**
     * Admin Console → ExiWave App: ExiWave removes a group (illegal content reported, spam ring…). Same as the
     * owner deleting it: members' apps drop it. The caller checks the admin's role and records the reason.
     */
    @Transactional
    public boolean adminRemove(UUID groupId, UUID actor) {
        GroupChat g = groups.findById(groupId).filter(x -> !x.isDeleted()).orElse(null);
        if (g == null) return false;
        List<UUID> ids = memberIds(groupId);
        g.delete(clock.instant());
        groups.save(g);
        members.deleteAll(members.findByGroupId(groupId));
        events.publishEvent(new DomainEvents.GroupEvent(groupId, "group.deleted", actor, null, ids));
        return true;
    }

    // ------------------------------------------------------------------ GroupMembershipQuery

    @Override
    @Transactional(readOnly = true)
    public boolean isMember(UUID groupId, UUID userId) {
        return members.findByGroupIdAndUserId(groupId, userId).isPresent() && groups.findById(groupId).map(g -> !g.isDeleted()).orElse(false);
    }

    @Override
    @Transactional(readOnly = true)
    public boolean shareGroup(UUID a, UUID b) {
        return a != null && b != null && members.shareGroup(a, b);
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
        if (requests != null) requests.deleteByUserId(userId);
    }

    @Override
    public Object exportUserData(UUID userId) {
        return Map.of("groups", members.findByUserId(userId).stream()
                .map(m -> Map.of("groupId", m.getGroupId(), "role", m.getRole().name(), "joinedAt", m.getJoinedAt())).toList());
    }
}
