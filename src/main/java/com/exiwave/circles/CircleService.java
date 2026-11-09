package com.exiwave.circles;

import com.exiwave.circles.CircleDtos.*;
import com.exiwave.common.api.PageResponse;
import com.exiwave.common.audit.AuditService;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.events.DomainEvents;
import com.exiwave.common.lifecycle.AccountDataEraser;
import com.exiwave.common.lifecycle.AccountDataExporter;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.groups.GroupMember;
import com.exiwave.groups.GroupService;
import com.exiwave.identity.DeviceRepository;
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
 * Real-Life Circles: membership + moderation + shared items (updates, tasks, events). Invitations are
 * MESSAGE-channel contact attempts (same rule as groups). Messaging inside a circle uses ordinary
 * group transport; circles themselves hold only coordination items.
 */
@Service
public class CircleService implements AccountDataEraser, AccountDataExporter {
    private static final int MAX_MEMBERS = 500;

    private final CircleRepositories.Circles circles;
    private final CircleRepositories.Members members;
    private final CircleRepositories.Items items;
    private final UserService users;
    private final DeviceRepository devices;
    private final CommunicationAuthorizationService authz;
    private final RateLimiter rateLimiter;
    private final AuditService audit;
    private final ApplicationEventPublisher events;
    private final Clock clock;
    private final com.exiwave.circles.verification.CommunityVerificationService verification;
    private GroupService groups;

    /** Setter-injected: announcement groups are optional collaborators (unit tests build the service without them). */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void setGroupService(GroupService groups) { this.groups = groups; }

    public CircleService(CircleRepositories.Circles circles, CircleRepositories.Members members, CircleRepositories.Items items,
                         UserService users, DeviceRepository devices, CommunicationAuthorizationService authz, RateLimiter rateLimiter,
                         AuditService audit, ApplicationEventPublisher events, Clock clock,
                         com.exiwave.circles.verification.CommunityVerificationService verification) {
        this.verification = verification;
        this.circles = circles;
        this.members = members;
        this.items = items;
        this.users = users;
        this.devices = devices;
        this.authz = authz;
        this.rateLimiter = rateLimiter;
        this.audit = audit;
        this.events = events;
        this.clock = clock;
    }

    @Transactional
    public CircleView create(AuthenticatedUser me, CreateCircle req) {
        rateLimiter.check("circle:create:" + me.userId(), 20, Duration.ofHours(1));
        Instant now = clock.instant();
        Circle c = new Circle(req.name().trim(), req.kind(), req.description(), me.userId(), now);
        if (req.sector() != null) c.setSector(req.sector(), now);   // classification only: verification stays UNVERIFIED
        c = circles.save(c);
        members.save(new CircleMember(c.getId(), me.userId(), CircleMember.Role.OWNER, "ACTIVE", now));
        if (groups != null) {
            c.setAnnouncementGroupId(groups.createAnnouncementGroup(c.getId(), c.getName(), me.userId()));
            c = circles.save(c);
        }
        audit.success(me.userId(), me.deviceId(), "CIRCLE_CREATED", "circle", c.getId().toString());
        return view(c, me.userId());
    }

    @Transactional(readOnly = true)
    public PageResponse<CircleView> mine(AuthenticatedUser me, String state, int page, int size) {
        var p = members.findByUserIdAndState(me.userId(), state == null ? "ACTIVE" : state, PageRequest.of(page, Math.min(size, 100)));
        return PageResponse.from(p, m -> view(circles.findById(m.getCircleId()).orElseThrow(), me.userId()));
    }

    /** Search the communities you belong to or are invited to, by name, sector and verification. */
    @Transactional(readOnly = true)
    public PageResponse<CircleView> search(AuthenticatedUser me, String q, String sector, String verified, int page, int size) {
        if (sector != null && !java.util.Set.of("GOVERNMENT", "JOBS", "EDUCATION", "BUSINESS").contains(sector)) throw ApiException.badRequest("Unknown sector.");
        String v = verified == null ? "all" : verified;
        if (!java.util.Set.of("all", "verified", "unverified").contains(v)) throw ApiException.badRequest("verified must be all, verified or unverified.");
        var p = circles.search(me.userId(), q == null || q.isBlank() ? null : q.trim(), sector, "verified".equals(v), "unverified".equals(v),
                clock.instant(), PageRequest.of(page, Math.min(Math.max(size, 1), 100)));
        return PageResponse.from(p, c -> view(c, me.userId()));
    }

    @Transactional(readOnly = true)
    public CircleView get(AuthenticatedUser me, UUID circleId) {
        requireActive(circleId, me.userId());
        return view(active(circleId), me.userId());
    }

    @Transactional
    public CircleView update(AuthenticatedUser me, UUID circleId, UpdateCircle req) {
        Circle c = active(circleId);
        requireModerator(circleId, me.userId());
        c.update(req.name() == null ? null : req.name().trim(), req.description(), clock.instant());
        if (req.sector() != null && !req.sector().equals(c.getSector())) {
            String old = c.getSector();
            boolean review = c.setSector(req.sector(), clock.instant());
            audit.record(me.userId(), me.deviceId(), "CIRCLE_SECTOR_CHANGED", "circle", circleId.toString(), "SUCCESS", (old == null ? "none" : old) + "->" + req.sector());
            verification.onSectorChanged(c, old, me.userId(), review);
        }
        notifyMembers(circleId, "circle.updated", me.userId());
        return view(circles.save(c), me.userId());
    }

    @Transactional
    public void delete(AuthenticatedUser me, UUID circleId) {
        Circle c = active(circleId);
        if (requireActive(circleId, me.userId()).getRole() != CircleMember.Role.OWNER) throw ApiException.forbidden("Only the owner can delete the circle.");
        notifyMembers(circleId, "circle.deleted", me.userId());
        if (groups != null && c.getAnnouncementGroupId() != null) groups.deleteAnnouncementGroup(c.getAnnouncementGroupId(), me.userId());
        c.delete(clock.instant());
        circles.save(c);
        members.deleteAll(members.findByCircleIdAndState(circleId, "ACTIVE"));
        audit.success(me.userId(), me.deviceId(), "CIRCLE_DELETED", "circle", circleId.toString());
    }

    // ------------------------------------------------------------------ membership

    @Transactional(readOnly = true)
    public List<MemberView> listMembers(AuthenticatedUser me, UUID circleId) {
        CircleMember viewer = requireActive(circleId, me.userId());
        List<CircleMember> ms = members.findByCircleIdAndState(circleId, "ACTIVE");
        // Owner + moderators manage membership, so they see everyone. An ordinary member sees only the people who run
        // the community and themselves — never the full list of other members (their names and who belongs).
        if (!viewer.canModerate())
            ms = ms.stream().filter(m -> m.getRole() != CircleMember.Role.MEMBER || m.getUserId().equals(me.userId())).toList();
        Map<UUID, UserDtos.PublicProfile> profiles = users.publicProfiles(ms.stream().map(CircleMember::getUserId).toList());
        return ms.stream().map(m -> new MemberView(m.getUserId(), profiles.containsKey(m.getUserId()) ? profiles.get(m.getUserId()).displayName() : "",
                m.getRole(), m.getState(), m.getJoinedAt())).toList();
    }

    @Transactional
    public Map<String, Integer> invite(AuthenticatedUser me, UUID circleId, InviteMembers req) {
        active(circleId);
        requireModerator(circleId, me.userId());
        rateLimiter.check("circle:invite:" + me.userId(), 200, Duration.ofHours(1));
        Instant now = clock.instant();
        int sent = 0, skipped = 0;
        for (UUID userId : new LinkedHashSet<>(req.userIds())) {
            Optional<CircleMember> existing = members.findByCircleIdAndUserId(circleId, userId);
            if (userId.equals(me.userId()) || existing.filter(m -> !"REMOVED".equals(m.getState())).isPresent()
                    || members.countByCircleIdAndState(circleId, "ACTIVE") + sent >= MAX_MEMBERS
                    || !authz.authorize(me.userId(), userId, Channel.MESSAGE).authorized()) {
                skipped++;
                continue;
            }
            // WhatsApp-style: added straight away as an ACTIVE member (they can leave any time).
            CircleMember m = existing.orElseGet(() -> new CircleMember(circleId, userId, CircleMember.Role.MEMBER, "ACTIVE", now));
            m.setState("ACTIVE", now);
            members.save(m);
            syncAnnouncements(circleId, m, me.userId());
            sent++;
            events.publishEvent(new DomainEvents.PushRequested(userId, null, "circle.added", "cadd:" + circleId + ":" + userId,
                    Map.of("circleId", circleId.toString(), "inviterId", me.userId().toString()), false, false));
            notifyMembers(circleId, "circle.member-joined", userId);
        }
        return Map.of("sent", sent, "skipped", skipped);
    }

    @Transactional
    public CircleView respond(AuthenticatedUser me, UUID circleId, boolean accept) {
        Circle c = active(circleId);
        CircleMember m = members.findByCircleIdAndUserId(circleId, me.userId()).filter(x -> "INVITED".equals(x.getState()))
                .orElseThrow(() -> ApiException.notFound("Invitation"));
        if (accept) {
            m.setState("ACTIVE", clock.instant());
            members.save(m);
            syncAnnouncements(circleId, m, me.userId());
            notifyMembers(circleId, "circle.member-joined", me.userId());
        } else {
            members.delete(m);
        }
        return view(c, me.userId());
    }

    @Transactional
    public void leave(AuthenticatedUser me, UUID circleId) {
        active(circleId);
        CircleMember m = requireActive(circleId, me.userId());
        if (m.getRole() == CircleMember.Role.OWNER) {
            List<CircleMember> others = members.findByCircleIdAndState(circleId, "ACTIVE").stream().filter(x -> !x.getUserId().equals(me.userId())).toList();
            if (others.isEmpty()) { delete(me, circleId); return; }
            CircleMember next = others.stream().sorted(Comparator.comparing((CircleMember x) -> x.getRole() == CircleMember.Role.MODERATOR ? 0 : 1)
                    .thenComparing(CircleMember::getJoinedAt)).findFirst().orElseThrow();
            next.setRole(CircleMember.Role.OWNER);
            members.save(next);
            syncAnnouncements(circleId, next, me.userId());
        }
        members.delete(m);
        unsyncAnnouncements(circleId, me.userId(), me.userId());
        notifyMembers(circleId, "circle.member-left", me.userId());
    }

    @Transactional
    public void removeMember(AuthenticatedUser me, UUID circleId, UUID userId) {
        active(circleId);
        CircleMember actor = requireModerator(circleId, me.userId());
        CircleMember target = members.findByCircleIdAndUserId(circleId, userId).orElseThrow(() -> ApiException.notFound("Member"));
        if (target.getRole() == CircleMember.Role.OWNER) throw ApiException.forbidden("The owner cannot be removed.");
        if (target.getRole() == CircleMember.Role.MODERATOR && actor.getRole() != CircleMember.Role.OWNER) throw ApiException.forbidden("Only the owner can remove a moderator.");
        target.setState("REMOVED", clock.instant());
        members.save(target);
        unsyncAnnouncements(circleId, userId, me.userId());
        audit.success(me.userId(), me.deviceId(), "CIRCLE_MEMBER_REMOVED", "circle", circleId + ":" + userId);
    }

    @Transactional
    public void setRole(AuthenticatedUser me, UUID circleId, UUID userId, CircleMember.Role role) {
        active(circleId);
        if (requireActive(circleId, me.userId()).getRole() != CircleMember.Role.OWNER) throw ApiException.forbidden("Only the owner can change roles.");
        if (userId.equals(me.userId())) throw ApiException.badRequest("Transfer ownership by promoting someone else.");
        CircleMember target = members.findByCircleIdAndUserId(circleId, userId).filter(CircleMember::isActive).orElseThrow(() -> ApiException.notFound("Member"));
        if (role == CircleMember.Role.OWNER) {
            CircleMember owner = requireActive(circleId, me.userId());
            owner.setRole(CircleMember.Role.MODERATOR);
            members.save(owner);
        }
        target.setRole(role);
        members.save(target);
        // New owner first, so the group is never left without one.
        syncAnnouncements(circleId, target, me.userId());
        if (role == CircleMember.Role.OWNER) syncAnnouncements(circleId, requireActive(circleId, me.userId()), me.userId());
    }

    // ------------------------------------------------------------------ announcements

    /**
     * The community's announcement group (WhatsApp Communities): created on demand for communities made
     * before announcements existed, then filled with every active member. Community admins only.
     */
    @Transactional
    public Map<String, UUID> ensureAnnouncements(AuthenticatedUser me, UUID circleId) {
        Circle c = active(circleId);
        requireModerator(circleId, me.userId());
        if (groups == null) throw ApiException.invalidState("Announcements aren't available right now.");
        if (c.getAnnouncementGroupId() == null) {
            UUID owner = members.findByCircleIdAndState(circleId, "ACTIVE").stream().filter(x -> x.getRole() == CircleMember.Role.OWNER)
                    .map(CircleMember::getUserId).findFirst().orElse(me.userId());
            c.setAnnouncementGroupId(groups.createAnnouncementGroup(circleId, c.getName(), owner));
            circles.save(c);
            for (CircleMember m : members.findByCircleIdAndState(circleId, "ACTIVE")) {
                if (!m.getUserId().equals(owner)) syncAnnouncements(circleId, m, me.userId());
            }
            audit.success(me.userId(), me.deviceId(), "CIRCLE_ANNOUNCEMENTS_CREATED", "circle", circleId.toString());
        }
        return Map.of("groupId", c.getAnnouncementGroupId());
    }

    /** Community admins (owner, moderators) are announcement-group admins; everyone else is a member. */
    private void syncAnnouncements(UUID circleId, CircleMember m, UUID actor) {
        if (groups == null || !m.isActive()) return;
        circles.findById(circleId).map(Circle::getAnnouncementGroupId).ifPresent(gid -> groups.syncCommunityMember(gid, m.getUserId(),
                switch (m.getRole()) { case OWNER -> GroupMember.Role.OWNER; case MODERATOR -> GroupMember.Role.ADMIN; case MEMBER -> GroupMember.Role.MEMBER; },
                actor));
    }

    private void unsyncAnnouncements(UUID circleId, UUID userId, UUID actor) {
        if (groups == null) return;
        circles.findById(circleId).map(Circle::getAnnouncementGroupId).ifPresent(gid -> groups.syncCommunityMember(gid, userId, null, actor));
    }

    // ------------------------------------------------------------------ items

    @Transactional
    public ItemView createItem(AuthenticatedUser me, UUID circleId, CreateItem req) {
        active(circleId);
        requireActive(circleId, me.userId());
        rateLimiter.check("circle:item:" + me.userId(), 300, Duration.ofHours(1));
        if (req.assignedTo() != null && members.findByCircleIdAndUserId(circleId, req.assignedTo()).filter(CircleMember::isActive).isEmpty()) {
            throw ApiException.badRequest("Assignee is not a member of the circle.");
        }
        CircleItem i = items.save(new CircleItem(circleId, req.type(), req.title().trim(), req.body(), req.startsAt(), req.endsAt(), req.dueAt(),
                req.assignedTo(), me.userId(), clock.instant()));
        notifyMembers(circleId, "circle.item-created", me.userId());
        return item(i);
    }

    @Transactional(readOnly = true)
    public PageResponse<ItemView> listItems(AuthenticatedUser me, UUID circleId, String type, int page, int size) {
        requireActive(circleId, me.userId());
        var pageable = PageRequest.of(page, Math.min(size, 100));
        return PageResponse.from(type == null || type.isBlank() ? items.listAll(circleId, pageable) : items.listByType(circleId, type, pageable), CircleService::item);
    }

    @Transactional
    public ItemView updateItem(AuthenticatedUser me, UUID circleId, UUID itemId, UpdateItem req) {
        active(circleId);
        CircleMember m = requireActive(circleId, me.userId());
        CircleItem i = items.findByIdAndCircleId(itemId, circleId).filter(x -> !x.isDeleted()).orElseThrow(() -> ApiException.notFound("Item"));
        boolean author = i.getCreatedBy().equals(me.userId());
        boolean assignee = me.userId().equals(i.getAssignedTo());
        boolean onlyCompletion = req.title() == null && req.body() == null && req.startsAt() == null && req.endsAt() == null && req.dueAt() == null && req.assignedTo() == null;
        if (!(author || m.canModerate() || (assignee && onlyCompletion))) throw ApiException.forbidden("You can't edit this item.");
        i.update(req.title() == null ? null : req.title().trim(), req.body(), req.startsAt(), req.endsAt(), req.dueAt(), req.assignedTo(), req.completed(), clock.instant());
        return item(items.save(i));
    }

    @Transactional
    public void deleteItem(AuthenticatedUser me, UUID circleId, UUID itemId) {
        active(circleId);
        CircleMember m = requireActive(circleId, me.userId());
        CircleItem i = items.findByIdAndCircleId(itemId, circleId).filter(x -> !x.isDeleted()).orElseThrow(() -> ApiException.notFound("Item"));
        if (!(i.getCreatedBy().equals(me.userId()) || m.canModerate())) throw ApiException.forbidden("You can't delete this item.");
        i.delete(clock.instant());
        items.save(i);
    }

    // ------------------------------------------------------------------ helpers

    private void notifyMembers(UUID circleId, String type, UUID actor) {
        Map<String, String> data = Map.of("circleId", circleId.toString(), "event", type, "actorId", actor.toString());
        for (CircleMember m : members.findByCircleIdAndState(circleId, "ACTIVE")) {
            if (m.getUserId().equals(actor)) continue;
            devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(m.getUserId())
                    .forEach(d -> events.publishEvent(new DomainEvents.RealtimeFrame(m.getUserId(), d.getId(), "circle.event", data)));
        }
    }

    private Circle active(UUID circleId) {
        Circle c = circles.findById(circleId).orElseThrow(() -> ApiException.notFound("Circle"));
        if (c.isDeleted()) throw ApiException.notFound("Circle");
        return c;
    }

    private CircleMember requireActive(UUID circleId, UUID userId) {
        return members.findByCircleIdAndUserId(circleId, userId).filter(CircleMember::isActive).orElseThrow(() -> ApiException.notFound("Circle"));
    }

    private CircleMember requireModerator(UUID circleId, UUID userId) {
        CircleMember m = requireActive(circleId, userId);
        if (!m.canModerate()) throw ApiException.forbidden("Only moderators can do that.");
        return m;
    }

    private CircleView view(Circle c, UUID viewer) {
        Optional<CircleMember> m = members.findByCircleIdAndUserId(c.getId(), viewer);
        return new CircleView(c.getId(), c.getName(), c.getKind(), c.getDescription(), c.getCreatedBy(),
                members.countByCircleIdAndState(c.getId(), "ACTIVE"), m.map(CircleMember::getRole).orElse(null),
                m.map(CircleMember::getState).orElse(null), c.getCreatedAt(), c.getUpdatedAt(),
                c.getSector(), com.exiwave.circles.verification.VerificationDtos.BadgeView.of(c, clock.instant()), c.getAnnouncementGroupId());
    }

    private static ItemView item(CircleItem i) {
        return new ItemView(i.getId(), i.getCircleId(), i.getType(), i.getTitle(), i.getBody(), i.getStartsAt(), i.getEndsAt(), i.getDueAt(),
                i.getAssignedTo(), i.getCompletedAt(), i.getCreatedBy(), i.getCreatedAt(), i.getUpdatedAt(), i.getVersion());
    }

    @Override
    public String domain() { return "circles"; }

    @Override
    public void eraseUserData(UUID userId) {
        for (CircleMember m : members.findByUserId(userId)) {
            if (m.getRole() == CircleMember.Role.OWNER && m.isActive()) {
                members.findByCircleIdAndState(m.getCircleId(), "ACTIVE").stream().filter(x -> !x.getUserId().equals(userId))
                        .min(Comparator.comparing(CircleMember::getJoinedAt))
                        .ifPresentOrElse(n -> { n.setRole(CircleMember.Role.OWNER); members.save(n); },
                                () -> circles.findById(m.getCircleId()).ifPresent(c -> { c.delete(clock.instant()); circles.save(c); }));
            }
        }
        members.deleteByUserId(userId);
        items.unassign(userId);
        items.softDeleteByAuthor(userId);
    }

    @Override
    public Object exportUserData(UUID userId) {
        return Map.of("circles", members.findByUserId(userId).stream()
                .map(m -> Map.of("circleId", m.getCircleId(), "role", m.getRole().name(), "state", m.getState(), "joinedAt", m.getJoinedAt())).toList());
    }
}
