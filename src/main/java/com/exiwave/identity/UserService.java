package com.exiwave.identity;

import com.exiwave.common.error.ApiException;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.identity.dto.UserDtos.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

@Service
public class UserService {
    private final UserRepository users;
    private final Clock clock;

    public UserService(UserRepository users, Clock clock) {
        this.users = users;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public MeView me(AuthenticatedUser me) {
        User u = require(me.userId());
        return new MeView(u.getId(), u.getDisplayName(), u.getAbout(), u.getPhoneRegion(), u.getPhoneE164(), u.getState().name(),
                u.getAvatarUpdatedAt(), u.getCreatedAt(), u.getDeletionRequestedAt());
    }

    @Transactional
    public MeView updateProfile(AuthenticatedUser me, UpdateProfile req) {
        User u = require(me.userId());
        u.updateProfile(req.displayName() == null ? null : req.displayName().trim(), req.about() == null ? null : req.about().trim(),
                clock.instant());
        users.save(u);
        return me(me);
    }

    @Transactional(readOnly = true)
    public PublicProfile publicProfile(UUID userId) {
        User u = require(userId);
        if (u.getState() == UserState.DELETED) throw ApiException.notFound("User");
        return new PublicProfile(u.getId(), u.getDisplayName(), u.getAbout(), u.getPhoneE164(), u.getAvatarUpdatedAt());
    }

    @Transactional(readOnly = true)
    public Map<UUID, PublicProfile> publicProfiles(List<UUID> ids) {
        return users.findAllById(ids).stream().filter(u -> u.getState() != UserState.DELETED)
                .collect(Collectors.toMap(User::getId, u -> new PublicProfile(u.getId(), u.getDisplayName(), u.getAbout(), u.getPhoneE164(), u.getAvatarUpdatedAt())));
    }

    @Transactional(readOnly = true)
    public boolean existsActive(UUID userId) {
        return users.findById(userId).map(User::isActive).orElse(false);
    }

    public User require(UUID userId) {
        return users.findById(userId).orElseThrow(() -> ApiException.notFound("User"));
    }
}
