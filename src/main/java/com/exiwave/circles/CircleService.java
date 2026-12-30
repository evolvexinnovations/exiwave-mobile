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
    static final int MAX_PINNED = 3;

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
    private CircleRepositories.Images images;
    private org.springframework.jdbc.core.JdbcTemplate jdbc;

    /** Images and group counts (TC-247); optional like the announcement groups. */
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void setCommunityExtras(CircleRepositories.Images images, org.springframework.jdbc.core.JdbcTemplate jdbc) { this.images = images; this.jdbc = jdbc; }

    static final long MAX_IMAGE_BYTES = 2_097_152; // 2 MiB: the app crops and compresses well below this
    /** 30 Dec (tester row 39): item types only the circle's admins and moderators create, edit and delete. */
    static final java.util.Set<String> STAFF_ITEMS = java.util.Set.of("UPDATE", "EVENT");
    static final java.util.Set<String> IMAGE_TYPES = java.util.Set.of("image/jpeg", "image/png", "image/webp");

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
        // No sector, no verification and no approval needed (TC-247): a community is ready as soon as it has a name.
        Circle c = new Circle(req.name().trim(), req.kind() == null ? "OTHER" : req.kind(), req.description() == null ? "" : req.description().trim(), me.userId(), now);
        if (req.sector() != null) c.setSector(req.sector(), now);   // classification only: verification stays UNVERIFIED
        c.updateDetails(req.category(), req.website() == null ? null : cleanWebsite(req.website()), req.info(), req.rules(), now);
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
        requireAdmin(circleId, me.userId());
        if (req.name() != null && req.name().isBlank()) throw ApiException.badRequest("The circle needs a name.");
        c.update(req.name() == null ? null : req.name().trim(), req.description() == null ? null : req.description().trim(), clock.instant());
        c.updateDetails(req.category(), req.website() == null ? null : cleanWebsite(req.website()), req.info(), req.rules(), clock.instant());
        if (req.sector() != null && !req.sector().equals(c.getSector())) {
            String old = c.getSector();
            boolean review = c.setSector(req.sector(), clock.instant());
            audit.record(me.userId(), me.deviceId(), "CIRCLE_SECTOR_CHANGED", "circle", circleId.toString(), "SUCCESS", (old == null ? "none" : old) + "->" + req.sector());
            verification.onSectorChanged(c, old, me.userId(), review);
        }
        if (req.groupCreatePolicy() != null && !req.groupCreatePolicy().equals(c.getGroupCreatePolicy())) {
            String old = c.getGroupCreatePolicy();
            c.setGroupCreatePolicy(req.groupCreatePolicy(), clock.instant());
            audit.record(me.userId(), me.deviceId(), "CIRCLE_GROUP_POLICY_CHANGED", "circle", circleId.toString(), "SUCCESS", old + "->" + req.groupCreatePolicy());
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

    /**
     * The Members tab (TC-247): search by name, paged, staff first. Staff see everyone; an ordinary member sees
     * the people who run the community and themselves (unchanged privacy rule), and {@code fullList} says so.
     */
    @Transactional(readOnly = true)
    public MemberPage memberPage(AuthenticatedUser me, UUID circleId, String q, int page, int size) {
        CircleMember viewer = requireActive(circleId, me.userId());
        String needle = q == null ? "" : q.trim().toLowerCase(java.util.Locale.ROOT);
        List<MemberView> all = listMembers(me, circleId).stream()
                .filter(m -> needle.isEmpty() || (m.displayName() != null && m.displayName().toLowerCase(java.util.Locale.ROOT).contains(needle)))
                .sorted(Comparator.comparing((MemberView m) -> -roleRank(m.role())).thenComparing(m -> m.displayName() == null ? "" : m.displayName().toLowerCase(java.util.Locale.ROOT)))
                .toList();
        int sz = Math.min(Math.max(size, 1), 100);
        int from = Math.min(Math.max(page, 0) * sz, all.size());
        int to = Math.min(from + sz, all.size());
        return new MemberPage(all.subList(from, to), Math.max(page, 0), sz, all.size(), to < all.size(),
                members.countByCircleIdAndState(circleId, "ACTIVE"), viewer.canModerate());
    }

    static int roleRank(CircleMember.Role r) { return switch (r) { case OWNER -> 3; case ADMIN -> 2; case MODERATOR -> 1; case MEMBER -> 0; }; }

    // ------------------------------------------------------------------ images (profile image, cover banner)

    public record Image(String contentType, byte[] data, Instant updatedAt) {}

    @Transactional
    public Instant setImage(AuthenticatedUser me, UUID circleId, String kind, String contentType, byte[] data) {
        Circle c = active(circleId);
        requireAdmin(circleId, me.userId());
        if (images == null) throw ApiException.invalidState("Circle images aren't available right now.");
        String k = imageKind(kind);
        String ct = contentType == null ? "" : contentType.toLowerCase(java.util.Locale.ROOT).split(";")[0].trim();
        if (!IMAGE_TYPES.contains(ct)) throw new ApiException(com.exiwave.common.error.ErrorCode.UNSUPPORTED_MEDIA_TYPE, "Use a JPEG, PNG or WebP image.");
        if (data == null || data.length == 0) throw ApiException.badRequest("The image is empty.");
        if (data.length > MAX_IMAGE_BYTES) throw new ApiException(com.exiwave.common.error.ErrorCode.PAYLOAD_TOO_LARGE, "Images must be under 2 MB.");
        if (!looksLike(ct, data)) throw new ApiException(com.exiwave.common.error.ErrorCode.UNSUPPORTED_MEDIA_TYPE, "That file isn't a valid image.");
        rateLimiter.check("circle:image:" + me.userId(), 60, Duration.ofHours(1));
        Instant now = clock.instant();
        images.findById(new CommunityImage.Key(circleId, k)).ifPresentOrElse(i -> { i.replace(ct, data, now); images.save(i); },
                () -> images.save(new CommunityImage(circleId, k, ct, data, now)));
        c.markImage(k, now, now);
        circles.save(c);
        notifyMembers(circleId, "circle.updated", me.userId());
        return now;
    }

    @Transactional(readOnly = true)
    public Image image(AuthenticatedUser me, UUID circleId, String kind) {
        active(circleId);
        // Members and invited people (the invitation card shows the community's images).
        members.findByCircleIdAndUserId(circleId, me.userId()).filter(m -> m.isActive() || "INVITED".equals(m.getState()))
                .orElseThrow(() -> ApiException.notFound("Circle"));
        if (images == null) throw ApiException.notFound("Image");
        CommunityImage i = images.findById(new CommunityImage.Key(circleId, imageKind(kind))).orElseThrow(() -> ApiException.notFound("Image"));
        return new Image(i.getContentType(), i.getData(), i.getUpdatedAt());
    }

    @Transactional
    public void deleteImage(AuthenticatedUser me, UUID circleId, String kind) {
        Circle c = active(circleId);
        requireAdmin(circleId, me.userId());
        String k = imageKind(kind);
        if (images != null) images.deleteById(new CommunityImage.Key(circleId, k));
        c.markImage(k, null, clock.instant());
        circles.save(c);
    }

    static String imageKind(String kind) {
        String k = kind == null ? "" : kind.trim().toUpperCase(java.util.Locale.ROOT);
        if (!k.equals("AVATAR") && !k.equals("COVER")) throw ApiException.badRequest("Image must be avatar or cover.");
        return k;
    }

    /** Magic bytes match the declared type (never store something else under an image type). */
    static boolean looksLike(String ct, byte[] d) {
        return switch (ct) {
            case "image/jpeg" -> d.length > 3 && (d[0] & 0xff) == 0xFF && (d[1] & 0xff) == 0xD8 && (d[2] & 0xff) == 0xFF;
            case "image/png" -> d.length > 8 && (d[0] & 0xff) == 0x89 && d[1] == 'P' && d[2] == 'N' && d[3] == 'G';
            case "image/webp" -> d.length > 12 && d[0] == 'R' && d[1] == 'I' && d[2] == 'F' && d[3] == 'F' && d[8] == 'W' && d[9] == 'E' && d[10] == 'B' && d[11] == 'P';
            default -> false;
        };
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
            if (userId.equals(me.userId()) || existing.filter(m -> !"REMOVED".equals(m.getState()) && !"DECLINED".equals(m.getState())).isPresent()
                    || members.countByCircleIdAndState(circleId, "ACTIVE") + sent >= MAX_MEMBERS
                    || !authz.authorizeForGroup(me.userId(), userId, Channel.MESSAGE).authorized()) { // 12 Dec: Timer Rules are 1:1 only
                skipped++;
                continue;
            }
            // WhatsApp-style: added straight away as an ACTIVE member (they can leave any time) — 23 Dec: unless their
            // "who can add me to groups" doesn't allow this person; then it's an invitation they accept or decline.
            boolean direct = profilePrivacy == null || profilePrivacy.canAddToGroups(userId, me.userId());
            CircleMember m = existing.orElseGet(() -> new CircleMember(circleId, userId, CircleMember.Role.MEMBER, direct ? "ACTIVE" : "INVITED", now));
            m.setRole(CircleMember.Role.MEMBER);
            m.setState(direct ? "ACTIVE" : "INVITED", now);
            m.markInvited(me.userId(), now);
            if (direct) m.markDecided(now);
            members.save(m);
            sent++;
            if (direct) {
                syncAnnouncements(circleId, m, me.userId());
                events.publishEvent(new DomainEvents.PushRequested(userId, null, "circle.added", "cadd:" + circleId + ":" + userId,
                        Map.of("circleId", circleId.toString(), "inviterId", me.userId().toString()), false, false));
                notifyMembers(circleId, "circle.member-joined", userId);
            } else {
                events.publishEvent(new DomainEvents.PushRequested(userId, null, "circle.invite", "cinv:" + circleId + ":" + userId + ":" + now.toEpochMilli(),
                        Map.of("circleId", circleId.toString(), "inviterId", me.userId().toString()), false, false));
            }
        }
        return Map.of("sent", sent, "skipped", skipped);
    }

    @Transactional
    public CircleView respond(AuthenticatedUser me, UUID circleId, boolean accept) {
        Circle c = active(circleId);
        CircleMember m = members.findByCircleIdAndUserId(circleId, me.userId()).filter(x -> "INVITED".equals(x.getState()))
                .orElseThrow(() -> ApiException.notFound("Invitation"));
        m.markDecided(clock.instant());
        if (accept) {
            m.setState("ACTIVE", clock.instant());
            members.save(m);
            syncAnnouncements(circleId, m, me.userId());
            notifyMembers(circleId, "circle.member-joined", me.userId());
        } else if (m.getInvitedBy() != null) {
            // 23 Dec: kept as DECLINED for My Invitations → Declined (can be invited again).
            m.setState("DECLINED", clock.instant());
            members.save(m);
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
            CircleMember next = others.stream().sorted(Comparator.comparing((CircleMember x) -> -x.rank())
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
        CircleMember actor = requireActive(circleId, me.userId());
        CircleMember target = members.findByCircleIdAndUserId(circleId, userId).orElseThrow(() -> ApiException.notFound("Member"));
        if (target.getRole() == CircleMember.Role.OWNER) throw ApiException.forbidden("The owner cannot be removed.");
        // 30 Dec (tester row 40): only the circle's owner removes people (admins and moderators no longer can).
        if (actor.getRole() != CircleMember.Role.OWNER) throw ApiException.forbidden("Only the circle's owner can remove members.");
        target.setState("REMOVED", clock.instant());
        members.save(target);
        unsyncAnnouncements(circleId, userId, me.userId());
        audit.success(me.userId(), me.deviceId(), "CIRCLE_MEMBER_REMOVED", "circle", circleId + ":" + userId);
    }

    /**
     * Roles: only the owner gives roles (OWNER = hand over ownership; the old owner becomes an admin). Since 30 Dec
     * (tester row 40) admins and moderators change nobody's role.
     */
    @Transactional
    public void setRole(AuthenticatedUser me, UUID circleId, UUID userId, CircleMember.Role role) {
        active(circleId);
        CircleMember actor = requireActive(circleId, me.userId());
        if (userId.equals(me.userId())) throw ApiException.badRequest("Transfer ownership by promoting someone else.");
        CircleMember target = members.findByCircleIdAndUserId(circleId, userId).filter(CircleMember::isActive).orElseThrow(() -> ApiException.notFound("Member"));
        // 30 Dec (tester row 40): roles (Make admin / Make member / moderator / owner) are the circle owner's alone.
        if (actor.getRole() != CircleMember.Role.OWNER) throw ApiException.forbidden("Only the circle's owner can change roles.");
        if (role == CircleMember.Role.OWNER) {
            actor.setRole(CircleMember.Role.ADMIN);
            members.save(actor);
        }
        target.setRole(role);
        members.save(target);
        // New owner first, so the group is never left without one.
        syncAnnouncements(circleId, target, me.userId());
        if (role == CircleMember.Role.OWNER) syncAnnouncements(circleId, actor, me.userId());
        audit.record(me.userId(), me.deviceId(), "CIRCLE_ROLE_CHANGED", "circle", circleId + ":" + userId, "SUCCESS", role.name());
        notifyMembers(circleId, "circle.updated", me.userId());
    }

    /** Whether {@code actor} may act on {@code target} (remove, change role): staff over lower ranks only. */
    static boolean mayManage(CircleMember actor, CircleMember target) {
        if (!actor.canModerate() || target.getRole() == CircleMember.Role.OWNER) return false;
        if (actor.getRole() == CircleMember.Role.MODERATOR) return target.getRole() == CircleMember.Role.MEMBER;
        return actor.rank() > target.rank();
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
                switch (m.getRole()) { case OWNER -> GroupMember.Role.OWNER; case ADMIN, MODERATOR -> GroupMember.Role.ADMIN; case MEMBER -> GroupMember.Role.MEMBER; },
                actor));
    }

    private void unsyncAnnouncements(UUID circleId, UUID userId, UUID actor) {
        if (groups == null) return;
        circles.findById(circleId).map(Circle::getAnnouncementGroupId).ifPresent(gid -> groups.syncCommunityMember(gid, userId, null, actor));
    }

    // ------------------------------------------------------------------ items

    @Transactional
    public ItemView createItem(AuthenticatedUser me, UUID circleId, CreateItem req) {
        Circle circle = active(circleId);
        requireActive(circleId, me.userId());
        rateLimiter.check("circle:item:" + me.userId(), 300, Duration.ofHours(1));
        boolean announcement = "ANNOUNCEMENT".equals(req.type());
        if (announcement && !requireActive(circleId, me.userId()).canModerate()) throw ApiException.forbidden("Only the circle's admins and moderators can post announcements.");
        // 30 Dec (tester row 39): Updates & Events are posted by the circle's admins and moderators only (members read them).
        if (STAFF_ITEMS.contains(req.type()) && !requireActive(circleId, me.userId()).canModerate())
            throw ApiException.forbidden("Only the circle's admins and moderators can post updates and events.");
        if (req.assignedTo() != null && members.findByCircleIdAndUserId(circleId, req.assignedTo()).filter(CircleMember::isActive).isEmpty()) {
            throw ApiException.badRequest("Assignee is not a member of the circle.");
        }
        CircleItem i = items.save(new CircleItem(circleId, req.type(), req.title().trim(), req.body(), req.startsAt(), req.endsAt(), req.dueAt(),
                req.assignedTo(), me.userId(), clock.instant()));
        notifyMembers(circleId, announcement ? "circle.announcement" : "circle.item-created", me.userId());
        if (announcement) pushAnnouncement(circleId, circle.getName(), i, me.userId());
        return item(i);
    }

    @Transactional(readOnly = true)
    public PageResponse<ItemView> listItems(AuthenticatedUser me, UUID circleId, String type, int page, int size) {
        requireActive(circleId, me.userId());
        var pageable = PageRequest.of(page, Math.min(size, 100));
        var pg = type == null || type.isBlank() ? items.listAll(circleId, pageable)
                : "ANNOUNCEMENT".equals(type) ? items.announcements(circleId, pageable) : items.listByType(circleId, type, pageable);
        return PageResponse.from(pg, CircleService::item);
    }

    @Transactional
    public ItemView updateItem(AuthenticatedUser me, UUID circleId, UUID itemId, UpdateItem req) {
        active(circleId);
        CircleMember m = requireActive(circleId, me.userId());
        CircleItem i = items.findByIdAndCircleId(itemId, circleId).filter(x -> !x.isDeleted()).orElseThrow(() -> ApiException.notFound("Item"));
        boolean author = i.getCreatedBy().equals(me.userId());
        boolean assignee = me.userId().equals(i.getAssignedTo());
        boolean onlyCompletion = req.title() == null && req.body() == null && req.startsAt() == null && req.endsAt() == null && req.dueAt() == null && req.assignedTo() == null && req.pinned() == null;
        if ("ANNOUNCEMENT".equals(i.getType())) {
            // Announcements: staff only. Moderators edit their own; admins edit and pin any.
            if (!(m.isAdmin() || (m.canModerate() && author))) throw ApiException.forbidden("Only the circle's admins can change this announcement.");
            if (req.pinned() != null) {
                if (!m.canModerate()) throw ApiException.forbidden("You can't pin announcements.");
                if (req.pinned() && i.getPinnedAt() == null && items.countPinned(circleId) >= MAX_PINNED) throw ApiException.invalidState("Up to " + MAX_PINNED + " announcements can be pinned.");
                i.setPinned(req.pinned(), clock.instant());
            }
        } else if (STAFF_ITEMS.contains(i.getType())) {
            // 30 Dec (tester row 39): updates and events are managed by admins and moderators only.
            if (req.pinned() != null) throw ApiException.badRequest("Only announcements can be pinned.");
            if (!m.canModerate()) throw ApiException.forbidden("Only the circle's admins and moderators can change updates and events.");
        } else {
            if (req.pinned() != null) throw ApiException.badRequest("Only announcements can be pinned.");
            if (!(author || m.canModerate() || (assignee && onlyCompletion))) throw ApiException.forbidden("You can't edit this item.");
        }
        i.update(req.title() == null ? null : req.title().trim(), req.body(), req.startsAt(), req.endsAt(), req.dueAt(), req.assignedTo(), req.completed(), clock.instant());
        return item(items.save(i));
    }

    @Transactional
    public void deleteItem(AuthenticatedUser me, UUID circleId, UUID itemId) {
        active(circleId);
        CircleMember m = requireActive(circleId, me.userId());
        CircleItem i = items.findByIdAndCircleId(itemId, circleId).filter(x -> !x.isDeleted()).orElseThrow(() -> ApiException.notFound("Item"));
        boolean ok = "ANNOUNCEMENT".equals(i.getType()) ? (m.isAdmin() || (m.canModerate() && i.getCreatedBy().equals(me.userId())))
                : STAFF_ITEMS.contains(i.getType()) ? m.canModerate()
                : (i.getCreatedBy().equals(me.userId()) || m.canModerate());
        if (!ok) throw ApiException.forbidden("You can't delete this item.");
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

    private CircleMember requireAdmin(UUID circleId, UUID userId) {
        CircleMember m = requireActive(circleId, userId);
        if (!m.isAdmin()) throw ApiException.forbidden("Only the circle's owner and admins can do that.");
        return m;
    }

    private long groupCount(UUID circleId) {
        if (jdbc == null) return 0;
        Long n = jdbc.queryForObject("SELECT count(*) FROM community_group cg JOIN group_chat g ON g.id = cg.group_id WHERE cg.community_id = ? AND g.deleted_at IS NULL", Long.class, circleId);
        return n == null ? 0 : n;
    }

    /**
     * 3 Dec (owner: "website rejected"): one rule here and in the app (communityModel.websiteOk). Host labels of
     * letters (any script), digits and hyphens, a dot, and an ending of 2+ letters or a punycode xn-- ending;
     * optional trailing dot, port, path. Still refuses spaces, a missing dot and other schemes (javascript:, data:).
     */
    public static boolean websiteOk(String v) {
        return v.matches("(?i)https?://(?:[a-z0-9\\u00a1-\\uffff](?:[a-z0-9\\u00a1-\\uffff-]{0,62}[a-z0-9\\u00a1-\\uffff])?\\.)+(?:[a-z\\u00a1-\\uffff]{2,63}|xn--[a-z0-9-]{1,59})\\.?(?::[0-9]{1,5})?(?:[/?#]\\S*)?");
    }

    /** A website is optional; when given it must be a plain http(s) address (no javascript:, data: …). */
    static String cleanWebsite(String w) {
        String v = w.trim();
        if (v.isEmpty()) return "";
        if (!v.matches("(?i)https?://.+")) v = "https://" + v;
        if (!websiteOk(v)) throw ApiException.badRequest("Enter a website address like example.com.");
        return v;
    }

    private void pushAnnouncement(UUID circleId, String circleName, CircleItem i, UUID actor) {
        for (CircleMember x : members.findByCircleIdAndState(circleId, "ACTIVE")) {
            if (x.getUserId().equals(actor)) continue;
            events.publishEvent(new DomainEvents.PushRequested(x.getUserId(), null, "circle.announcement", "cann:" + i.getId() + ":" + x.getUserId(),
                    Map.of("circleId", circleId.toString(), "itemId", i.getId().toString(), "circleName", circleName == null ? "" : circleName), false, false));
        }
    }

    private CircleMember requireModerator(UUID circleId, UUID userId) {
        CircleMember m = requireActive(circleId, userId);
        if (!m.canModerate()) throw ApiException.forbidden("Only moderators can do that.");
        return m;
    }

    @org.springframework.beans.factory.annotation.Autowired(required = false) private com.exiwave.identity.ProfilePrivacyService profilePrivacy;

    /** 23 Dec (Circles ⋮ → My Invitations). state: PENDING / ACCEPTED (incl. added straight away) / DECLINED. */
    public record MyInvitation(UUID circleId, String circleName, UUID inviterId, String inviterName, String state, Instant invitedAt, Instant decidedAt,
                               Instant avatarUpdatedAt, long memberCount) {}

    @Transactional(readOnly = true)
    public List<MyInvitation> invitations(AuthenticatedUser me) {
        List<CircleMember> ms = members.findByUserIdAndInvitedByIsNotNullOrderByInvitedAtDesc(me.userId());
        Map<UUID, UserDtos.PublicProfile> names = users.publicProfiles(ms.stream().map(CircleMember::getInvitedBy).distinct().toList());
        List<MyInvitation> out = new ArrayList<>();
        for (CircleMember m : ms) {
            String state = switch (m.getState()) { case "INVITED" -> "PENDING"; case "ACTIVE" -> "ACCEPTED"; case "DECLINED" -> "DECLINED"; default -> null; };
            if (state == null) continue;
            Circle c = circles.findById(m.getCircleId()).orElse(null);
            if (c == null || c.isDeleted()) continue;
            out.add(new MyInvitation(c.getId(), c.getName(), m.getInvitedBy(), Optional.ofNullable(names.get(m.getInvitedBy())).map(UserDtos.PublicProfile::displayName).orElse(""),
                    state, m.getInvitedAt(), m.getDecidedAt(), c.getAvatarUpdatedAt(), members.countByCircleIdAndState(c.getId(), "ACTIVE")));
        }
        return out;
    }

    private CircleView view(Circle c, UUID viewer) {
        Optional<CircleMember> m = members.findByCircleIdAndUserId(c.getId(), viewer);
        UUID ownerId = members.findByCircleIdAndState(c.getId(), "ACTIVE").stream().filter(x -> x.getRole() == CircleMember.Role.OWNER)
                .map(CircleMember::getUserId).findFirst().orElse(c.getCreatedBy());
        String ownerName = java.util.Optional.ofNullable(users.publicProfiles(List.of(ownerId)).get(ownerId)).map(UserDtos.PublicProfile::displayName).orElse("");
        return new CircleView(c.getId(), c.getName(), c.getKind(), c.getDescription(), c.getCreatedBy(),
                members.countByCircleIdAndState(c.getId(), "ACTIVE"), m.map(CircleMember::getRole).orElse(null),
                m.map(CircleMember::getState).orElse(null), c.getCreatedAt(), c.getUpdatedAt(),
                c.getSector(), com.exiwave.circles.verification.VerificationDtos.BadgeView.of(c, clock.instant()), c.getAnnouncementGroupId(),
                groupCount(c.getId()), c.getAvatarUpdatedAt(), c.getCoverUpdatedAt(), c.getCategory(), c.getWebsite(), c.getInfo(), c.getRules(),
                ownerId, ownerName, c.getGroupCreatePolicy(), m.map(x -> x.mayCreateGroups(c.getGroupCreatePolicy())).orElse(false));
    }

    private static ItemView item(CircleItem i) {
        return new ItemView(i.getId(), i.getCircleId(), i.getType(), i.getTitle(), i.getBody(), i.getStartsAt(), i.getEndsAt(), i.getDueAt(),
                i.getAssignedTo(), i.getCompletedAt(), i.getCreatedBy(), i.getCreatedAt(), i.getUpdatedAt(), i.getVersion(), i.getPinnedAt());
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
