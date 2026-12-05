package com.exiwave.groups;

import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import com.exiwave.common.security.AuthenticatedUser;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Instant;
import java.util.Set;
import java.util.UUID;

/**
 * Group photos. Bytes live in {@link GroupAvatar}; a cache-busting timestamp lives on {@link GroupChat}
 * so clients know when to refetch. Mirrors {@code com.exiwave.identity.AvatarService}. Any member may
 * view or set the photo; only an owner/admin may clear it.
 */
@Service
public class GroupAvatarService {
    static final long MAX_BYTES = 1_048_576; // 1 MiB — a group photo, not a gallery upload
    static final Set<String> ALLOWED = Set.of("image/jpeg", "image/png", "image/webp");

    private final GroupRepositories.Groups groups;
    private final GroupRepositories.Members members;
    private final GroupRepositories.GroupAvatars avatars;
    private final Clock clock;
    private final org.springframework.context.ApplicationEventPublisher events;

    public GroupAvatarService(GroupRepositories.Groups groups, GroupRepositories.Members members,
                              GroupRepositories.GroupAvatars avatars, Clock clock, org.springframework.context.ApplicationEventPublisher events) {
        this.groups = groups;
        this.members = members;
        this.avatars = avatars;
        this.clock = clock;
        this.events = events;
    }

    /** 5 Dec (owner): a new / removed group photo shows for every member (it used to stay old until they reopened). */
    private void tell(UUID groupId, UUID actor, String what) {
        events.publishEvent(new com.exiwave.common.events.DomainEvents.GroupEvent(groupId, "group.updated", actor, null, members.memberIds(groupId), java.util.Map.of("photo", what)));
    }

    public record AvatarImage(String contentType, byte[] data, Instant updatedAt) {}

    @Transactional
    public Instant setAvatar(AuthenticatedUser me, UUID groupId, String contentType, byte[] data) {
        requireMember(groupId, me.userId());
        String ct = contentType == null ? "" : contentType.toLowerCase().trim();
        if (!ALLOWED.contains(ct)) throw new ApiException(ErrorCode.UNSUPPORTED_MEDIA_TYPE, "Use a JPEG, PNG, or WebP image.");
        if (data.length == 0) throw ApiException.badRequest("The image is empty.");
        if (data.length > MAX_BYTES) throw new ApiException(ErrorCode.PAYLOAD_TOO_LARGE, "Group photos must be under 1 MB.");
        GroupChat g = active(groupId);
        Instant now = clock.instant();
        avatars.findById(groupId)
                .ifPresentOrElse(a -> a.replace(ct, data, now),
                        () -> avatars.save(new GroupAvatar(groupId, ct, data, now)));
        g.markAvatar(now);
        groups.save(g);
        tell(groupId, me.userId(), "set");
        return now;
    }

    @Transactional(readOnly = true)
    public AvatarImage getAvatar(AuthenticatedUser me, UUID groupId) {
        requireMember(groupId, me.userId());
        GroupAvatar a = avatars.findById(groupId).orElseThrow(() -> ApiException.notFound("Avatar"));
        return new AvatarImage(a.getContentType(), a.getData(), a.getUpdatedAt());
    }

    @Transactional
    public void deleteAvatar(AuthenticatedUser me, UUID groupId) {
        GroupMember m = requireMember(groupId, me.userId());
        if (!m.isAdmin()) throw ApiException.forbidden("Only group admins can change the group photo.");
        GroupChat g = active(groupId);
        if (avatars.existsById(groupId)) avatars.deleteById(groupId);
        g.clearAvatar(clock.instant());
        groups.save(g);
        tell(groupId, me.userId(), "removed");
    }

    private GroupChat active(UUID groupId) {
        GroupChat g = groups.findById(groupId).orElseThrow(() -> ApiException.notFound("Group"));
        if (g.isDeleted()) throw ApiException.notFound("Group");
        return g;
    }

    private GroupMember requireMember(UUID groupId, UUID userId) {
        return members.findByGroupIdAndUserId(groupId, userId).orElseThrow(() -> ApiException.notFound("Group"));
    }
}
