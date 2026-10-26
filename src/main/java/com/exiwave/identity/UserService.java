package com.exiwave.identity;

import com.exiwave.common.error.ApiException;
import com.exiwave.common.security.BotUsers;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.identity.dto.UserDtos.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

@Service
public class UserService {
    private final UserRepository users;
    private final ProfilePrivacyService privacy;
    private final Clock clock;

    public UserService(UserRepository users, ProfilePrivacyService privacy, Clock clock) {
        this.users = users;
        this.privacy = privacy;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public MeView me(AuthenticatedUser me) {
        User u = require(me.userId());
        return new MeView(u.getId(), u.getDisplayName(), u.getAbout(), u.getPhoneRegion(), u.getPhoneE164(), u.getState().name(),
                u.getAvatarUpdatedAt(), u.getPhotoVisibility(), u.getCreatedAt(), u.getDeletionRequestedAt());
    }

    @Transactional
    public MeView updateProfile(AuthenticatedUser me, UpdateProfile req) {
        User u = require(me.userId());
        u.updateProfile(req.displayName() == null ? null : req.displayName().trim(), req.about() == null ? null : req.about().trim(),
                clock.instant());
        if (req.photoVisibility() != null) u.setPhotoVisibility(req.photoVisibility());
        users.save(u);
        return me(me);
    }

    @Transactional(readOnly = true)
    public PublicProfile publicProfile(UUID userId, UUID viewerId) {
        if (BotUsers.isBot(userId)) throw ApiException.notFound("User");
        User u = require(userId);
        if (u.getState() == UserState.DELETED) throw ApiException.notFound("User");
        // Hide the cache-busting timestamp when the viewer may not see the photo, so the client never fetches it.
        Instant avatarAt = privacy.canSeePhoto(userId, viewerId) ? u.getAvatarUpdatedAt() : null;
        return new PublicProfile(u.getId(), u.getDisplayName(), u.getAbout(), u.getPhoneE164(), avatarAt);
    }

    @Transactional(readOnly = true)
    public Map<UUID, PublicProfile> publicProfiles(List<UUID> ids) {
        return users.findAllById(ids).stream().filter(u -> u.getState() != UserState.DELETED).filter(u -> !BotUsers.isBot(u.getId()))
                .collect(Collectors.toMap(User::getId, u -> new PublicProfile(u.getId(), u.getDisplayName(), u.getAbout(), u.getPhoneE164(), u.getAvatarUpdatedAt())));
    }

    /** Whether a human account exists and is ACTIVE; computer players ({@link BotUsers}) are never "there". */
    @Transactional(readOnly = true)
    public boolean existsActive(UUID userId) {
        if (BotUsers.isBot(userId)) return false;
        return users.findById(userId).map(User::isActive).orElse(false);
    }

    public User require(UUID userId) {
        return users.findById(userId).orElseThrow(() -> ApiException.notFound("User"));
    }
}
