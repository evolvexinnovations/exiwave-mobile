package com.exiwave.identity;

import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import com.exiwave.common.lifecycle.AccountDataEraser;
import com.exiwave.common.security.AuthenticatedUser;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Instant;
import java.util.Set;
import java.util.UUID;

/**
 * Profile photos. Bytes live in {@link UserAvatar}; a cache-busting timestamp lives on {@link User}
 * so clients know when to refetch. Images are small and validated (type + size) before storage.
 */
@Service
public class AvatarService implements AccountDataEraser {
    static final long MAX_BYTES = 1_048_576; // 1 MiB — a profile photo, not a gallery upload
    static final Set<String> ALLOWED = Set.of("image/jpeg", "image/png", "image/webp");

    private final UserAvatarRepository avatars;
    private final UserRepository users;
    private final Clock clock;

    public AvatarService(UserAvatarRepository avatars, UserRepository users, Clock clock) {
        this.avatars = avatars;
        this.users = users;
        this.clock = clock;
    }

    public record AvatarImage(String contentType, byte[] data, Instant updatedAt) {}

    @Transactional
    public Instant setAvatar(AuthenticatedUser me, String contentType, byte[] data) {
        String ct = contentType == null ? "" : contentType.toLowerCase().trim();
        if (!ALLOWED.contains(ct)) throw new ApiException(ErrorCode.UNSUPPORTED_MEDIA_TYPE, "Use a JPEG, PNG, or WebP image.");
        if (data.length == 0) throw ApiException.badRequest("The image is empty.");
        if (data.length > MAX_BYTES) throw new ApiException(ErrorCode.PAYLOAD_TOO_LARGE, "Profile photos must be under 1 MB.");
        User u = users.findById(me.userId()).orElseThrow(() -> ApiException.notFound("User"));
        Instant now = clock.instant();
        avatars.findById(me.userId())
                .ifPresentOrElse(a -> a.replace(ct, data, now),
                        () -> avatars.save(new UserAvatar(me.userId(), ct, data, now)));
        u.markAvatar(now);
        users.save(u);
        return now;
    }

    @Transactional(readOnly = true)
    public AvatarImage getAvatar(UUID userId) {
        UserAvatar a = avatars.findById(userId).orElseThrow(() -> ApiException.notFound("Avatar"));
        return new AvatarImage(a.getContentType(), a.getData(), a.getUpdatedAt());
    }

    @Transactional
    public void deleteAvatar(AuthenticatedUser me) {
        if (avatars.existsById(me.userId())) avatars.deleteById(me.userId());
        users.findById(me.userId()).ifPresent(u -> { u.clearAvatar(clock.instant()); users.save(u); });
    }

    @Override public String domain() { return "avatar"; }

    @Override
    @Transactional
    public void eraseUserData(UUID userId) {
        if (avatars.existsById(userId)) avatars.deleteById(userId);
    }
}
