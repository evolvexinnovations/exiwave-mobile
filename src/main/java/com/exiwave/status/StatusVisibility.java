package com.exiwave.status;

import com.exiwave.contacts.RelationshipQuery;
import com.exiwave.official.OfficialAccount;
import com.exiwave.transfer.StatusMediaAccess;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.Instant;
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
        return posts.findById(statusId)
                .filter(p -> p.isVisible(now) || (p.getAuthorId().equals(viewer) && p.isAliveForAuthor(now)))
                .map(p -> canView(p, viewer)).orElse(false);
    }
}
