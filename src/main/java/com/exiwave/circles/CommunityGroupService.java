package com.exiwave.circles;

import com.exiwave.common.error.ApiException;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.groups.GroupAvatar;
import com.exiwave.groups.GroupService;
import com.exiwave.groups.dto.GroupDtos;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.Objects;
import java.util.UUID;

/**
 * The groups inside a community (WhatsApp Communities): community members see them and can join them;
 * the community's owner and moderators add groups they manage (or create new ones) and remove them.
 * A group belongs to at most one community. Removing a group from a community leaves the group as it was.
 */
@Service
public class CommunityGroupService {
    static final int MAX_GROUPS = 100;

    /**
     * {@code state}: JOINED (I'm in it), REQUESTED (waiting for the group's admins), NONE. {@code visibility}: OPEN (any
     * community member joins straight away) or APPROVAL (joining is a request). Fields after addedAt are new (TC-247).
     */
    public record CommunityGroupView(UUID groupId, String name, long memberCount, boolean member, Instant avatarUpdatedAt, Instant addedAt,
                                     String description, String visibility, String state, boolean groupAdmin) {
        static CommunityGroupView of(GroupService.CommunityGroupInfo g, Instant addedAt) {
            return new CommunityGroupView(g.groupId(), g.name(), g.memberCount(), g.member(), g.avatarUpdatedAt(), addedAt,
                    g.description() == null ? "" : g.description(), g.joinApproval() ? "APPROVAL" : "OPEN",
                    g.member() ? "JOINED" : g.requested() ? "REQUESTED" : "NONE", g.admin());
        }
    }

    private final CircleRepositories.Circles circles;
    private final CircleRepositories.Members members;
    private final GroupService groups;
    private final JdbcTemplate jdbc;
    private final Clock clock;

    public CommunityGroupService(CircleRepositories.Circles circles, CircleRepositories.Members members, GroupService groups, JdbcTemplate jdbc, Clock clock) {
        this.circles = circles;
        this.members = members;
        this.groups = groups;
        this.jdbc = jdbc;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public List<CommunityGroupView> list(AuthenticatedUser me, UUID circleId) {
        active(circleId);
        requireMember(circleId, me.userId());
        record Link(UUID groupId, Instant addedAt) {}
        List<Link> links = jdbc.query("SELECT group_id, added_at FROM community_group WHERE community_id = ? ORDER BY added_at",
                (rs, i) -> new Link(rs.getObject(1, UUID.class), rs.getTimestamp(2).toInstant()), circleId);
        return links.stream().map(l -> groups.communityGroupInfo(l.groupId(), me.userId())
                        .map(g -> CommunityGroupView.of(g, l.addedAt())).orElse(null))
                .filter(Objects::nonNull).toList();
    }

    /** Add a group I manage (owner/admin) to a community I moderate. */
    @Transactional
    public CommunityGroupView link(AuthenticatedUser me, UUID circleId, UUID groupId) {
        Circle c = active(circleId);
        requireAdmin(circleId, me.userId());
        return attach(me, c, groupId);
    }

    /** Attach a group the caller administers to the circle (callers check who may: admins for link, the policy for create). */
    private CommunityGroupView attach(AuthenticatedUser me, Circle c, UUID groupId) {
        UUID circleId = c.getId();
        if (groupId.equals(c.getAnnouncementGroupId())) throw ApiException.badRequest("That is the community's announcement group.");
        var info = groups.communityGroupInfo(groupId, me.userId()).orElseThrow(() -> ApiException.notFound("Group"));
        if (!groups.isGroupAdmin(groupId, me.userId())) throw ApiException.forbidden("Only the group's admins can add it to a community.");
        // A group whose community was deleted is free again.
        jdbc.update("DELETE FROM community_group cg USING circle c WHERE cg.group_id = ? AND c.id = cg.community_id AND c.deleted_at IS NOT NULL", groupId);
        UUID other = jdbc.query("SELECT community_id FROM community_group WHERE group_id = ?", (rs, i) -> rs.getObject(1, UUID.class), groupId).stream().findFirst().orElse(null);
        if (other != null && !other.equals(circleId)) throw ApiException.invalidState("This group is already part of another community.");
        if (other == null) {
            Integer n = jdbc.queryForObject("SELECT count(*) FROM community_group WHERE community_id = ?", Integer.class, circleId);
            if (n != null && n >= MAX_GROUPS) throw ApiException.invalidState("A community can have up to " + MAX_GROUPS + " groups.");
            jdbc.update("INSERT INTO community_group (community_id, group_id, added_by, added_at) VALUES (?, ?, ?, ?)",
                    circleId, groupId, me.userId(), Timestamp.from(clock.instant()));
        }
        return CommunityGroupView.of(info, clock.instant());
    }

    /**
     * Create a new group (me as its owner) inside the community. Who may is the circle's setting (3 Dec):
     * owner and admins always; moderators when it is MODERATORS; every member when it is MEMBERS. Checked here,
     * whatever the app shows.
     */
    @Transactional
    public CommunityGroupView createGroup(AuthenticatedUser me, UUID circleId, String name, String description) {
        String policy = active(circleId).getGroupCreatePolicy();
        CircleMember m = requireMember(circleId, me.userId());
        if (!m.mayCreateGroups(policy)) throw ApiException.forbidden(switch (policy) {
            case "MODERATORS" -> "Only the circle's owner, admins and moderators can create groups.";
            default -> "Only the circle's owner and admins can create groups.";
        });
        if (name == null || name.isBlank() || name.trim().length() > 100) throw ApiException.badRequest("Give the group a name (up to 100 characters).");
        if (description != null && description.trim().length() > 500) throw ApiException.badRequest("The description can be up to 500 characters.");
        var g = groups.create(me, new GroupDtos.CreateGroup(name.trim(), description == null || description.isBlank() ? null : description.trim(), List.of()));
        // 3 Dec: attach without the admins-only check of "add an existing group" — the circle's setting allowed it.
        return attach(me, active(circleId), g.id());
    }

    public CommunityGroupView createGroup(AuthenticatedUser me, UUID circleId, String name) { return createGroup(me, circleId, name, null); }

    /** A community group's photo for any community member (the group itself only serves it to its members). */
    @Transactional(readOnly = true)
    public GroupAvatar groupAvatar(AuthenticatedUser me, UUID circleId, UUID groupId) {
        active(circleId);
        requireMember(circleId, me.userId());
        Integer linked = jdbc.queryForObject("SELECT count(*) FROM community_group WHERE community_id = ? AND group_id = ?", Integer.class, circleId, groupId);
        if (linked == null || linked == 0) throw ApiException.notFound("Group");
        return groups.communityGroupAvatar(groupId).orElseThrow(() -> ApiException.notFound("Avatar"));
    }

    @Transactional
    public void unlink(AuthenticatedUser me, UUID circleId, UUID groupId) {
        active(circleId);
        requireAdmin(circleId, me.userId());
        jdbc.update("DELETE FROM community_group WHERE community_id = ? AND group_id = ?", circleId, groupId);
    }

    /** A community member joins one of its groups. */
    @Transactional
    public CommunityGroupView join(AuthenticatedUser me, UUID circleId, UUID groupId) {
        active(circleId);
        requireMember(circleId, me.userId());
        Integer linked = jdbc.queryForObject("SELECT count(*) FROM community_group WHERE community_id = ? AND group_id = ?", Integer.class, circleId, groupId);
        if (linked == null || linked == 0) throw ApiException.notFound("Group");
        groups.joinFromCommunity(groupId, me.userId());
        var g = groups.communityGroupInfo(groupId, me.userId()).orElseThrow(() -> ApiException.notFound("Group"));
        return CommunityGroupView.of(g, clock.instant());
    }

    private Circle active(UUID circleId) {
        Circle c = circles.findById(circleId).orElseThrow(() -> ApiException.notFound("Circle"));
        if (c.isDeleted()) throw ApiException.notFound("Circle");
        return c;
    }

    private CircleMember requireMember(UUID circleId, UUID userId) {
        return members.findByCircleIdAndUserId(circleId, userId).filter(CircleMember::isActive).orElseThrow(() -> ApiException.notFound("Circle"));
    }

    private void requireAdmin(UUID circleId, UUID userId) {
        if (!requireMember(circleId, userId).isAdmin()) throw ApiException.forbidden("Only the community's owner and admins can do that.");
    }
}
