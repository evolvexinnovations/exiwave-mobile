package com.exiwave.status;

import com.exiwave.contacts.RelationshipQuery;
import com.exiwave.official.OfficialAccount;
import com.exiwave.transfer.StatusMediaAccess;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;

/**
 * The single place that decides whether a user may see a status: author always; otherwise the viewer
 * must be one of the author's contacts, not blocked in either direction, and inside the audience rule
 * (CONTACTS / SELECTED / CONTACTS_EXCEPT). Shared by {@link StatusService} and the transfer relay, so a
 * status photo/video can only ever be downloaded by exactly the people who can see the status itself.
 */
@Component
public class StatusVisibility implements StatusMediaAccess {
    private final StatusRepositories.Posts posts;
    private final StatusRepositories.Audiences audiences;
    private final RelationshipQuery relationships;
    private final Clock clock;

    public StatusVisibility(StatusRepositories.Posts posts, StatusRepositories.Audiences audiences, RelationshipQuery relationships, Clock clock) {
        this.posts = posts;
        this.audiences = audiences;
        this.relationships = relationships;
        this.clock = clock;
    }

    public boolean canView(StatusPost p, UUID viewer) {
        if (p.getAuthorId().equals(viewer)) return true;
        // 8 Dec (owner): "if any new feature launches it posts status which can be viewed by all users" -
        // the official ExiWave account's announcements reach every user, not only its contacts. Nothing
        // but App Admin can ever create a post with this audience value (see AppAdminService), so this
        // never lets an ordinary user's status bypass the contacts check.
        if (OfficialAccount.STATUS_AUDIENCE_EVERYONE.equals(p.getAudience())) return true;
        if (!relationships.isContact(p.getAuthorId(), viewer)) return false;
        if (relationships.isBlockedEitherDirection(p.getAuthorId(), viewer)) return false;
        return switch (p.getAudience()) {
            case "SELECTED" -> audiences.existsByStatusIdAndUserId(p.getId(), viewer);
            case "CONTACTS_EXCEPT" -> !audiences.existsByStatusIdAndUserId(p.getId(), viewer);
            default -> true;
        };
    }

    /**
     * Media access: the status must still be live (not deleted, not expired) and visible to the viewer. Its author
     * may also fetch the media of a status scheduled for later (to preview it); nobody else can before it starts.
     */
    @Override
    public boolean canViewStatus(UUID statusId, UUID viewer) {
        Instant now = clock.instant();
        Optional<StatusPost> post = posts.findById(statusId);
        if (post.isEmpty()) return channelStatusMedia(statusId, viewer, now);
        return post.filter(p -> p.isVisible(now) || (p.getAuthorId().equals(viewer) && p.isAliveForAuthor(now)))
                .map(p -> canView(p, viewer)).orElse(false);
    }

    @org.springframework.beans.factory.annotation.Autowired(required = false) private org.springframework.jdbc.core.JdbcTemplate jdbc;

    /**
     * 23 Dec: a channel's Status photo / video (channels are public): anyone may fetch it while the status is live, the
     * channel is open and they haven't blocked it. (SQL here, not a call into the channels module, to keep the
     * transfer → status → channels beans free of a cycle; same rule as ChannelStatusService.canViewMedia.)
     */
    private boolean channelStatusMedia(UUID statusId, UUID viewer, Instant now) {
        if (jdbc == null) return false;
        return Boolean.TRUE.equals(jdbc.queryForObject("select exists(select 1 from channel_status s join channel c on c.id = s.channel_id "
                + "where s.id = ? and s.deleted_at is null and s.expires_at > ? and c.deleted_at is null "
                + "and not exists (select 1 from channel_block b where b.user_id = ? and b.channel_id = c.id))", Boolean.class, statusId, java.sql.Timestamp.from(now), viewer));
    }
}
