package com.exiwave.circles;

import com.exiwave.common.error.ApiException;
import com.exiwave.common.security.AuthenticatedUser;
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

    public record CommunityGroupView(UUID groupId, String name, long memberCount, boolean member, Instant avatarUpdatedAt, Instant addedAt) {}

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
                        .map(g -> new CommunityGroupView(g.groupId(), g.name(), g.memberCount(), g.member(), g.avatarUpdatedAt(), l.addedAt())).orElse(null))
                .filter(Objects::nonNull).toList();
    }

    /** Add a group I manage (owner/admin) to a community I moderate. */
    @Transactional
    public CommunityGroupView link(AuthenticatedUser me, UUID circleId, UUID groupId) {
        Circle c = active(circleId);
        requireModerator(circleId, me.userId());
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
        return new CommunityGroupView(info.groupId(), info.name(), info.memberCount(), info.member(), info.avatarUpdatedAt(), clock.instant());
    }

    /** Create a new group (me as owner) inside the community. */
    @Transactional
    public CommunityGroupView createGroup(AuthenticatedUser me, UUID circleId, String name) {
        active(circleId);
        requireModerator(circleId, me.userId());
        if (name == null || name.isBlank() || name.trim().length() > 100) throw ApiException.badRequest("Give the group a name (up to 100 characters).");
        var g = groups.create(me, new GroupDtos.CreateGroup(name.trim(), null, List.of()));
        return link(me, circleId, g.id());
    }

    @Transactional
    public void unlink(AuthenticatedUser me, UUID circleId, UUID groupId) {
        active(circleId);
        requireModerator(circleId, me.userId());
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
        return new CommunityGroupView(g.groupId(), g.name(), g.memberCount(), g.member(), g.avatarUpdatedAt(), clock.instant());
    }

    private Circle active(UUID circleId) {
        Circle c = circles.findById(circleId).orElseThrow(() -> ApiException.notFound("Circle"));
        if (c.isDeleted()) throw ApiException.notFound("Circle");
        return c;
    }

    private CircleMember requireMember(UUID circleId, UUID userId) {
        return members.findByCircleIdAndUserId(circleId, userId).filter(CircleMember::isActive).orElseThrow(() -> ApiException.notFound("Circle"));
    }

    private void requireModerator(UUID circleId, UUID userId) {
        if (!requireMember(circleId, userId).canModerate()) throw ApiException.forbidden("Only the community's owner and moderators can do that.");
    }
}
