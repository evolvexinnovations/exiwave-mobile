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
    /** 23 Dec (owner mockup "GIF ▶"): animated GIF profile photos, up to 2 MiB (a few seconds of a small loop). */
    static final long MAX_GIF_BYTES = 2_097_152;
    static final Set<String> ALLOWED = Set.of("image/jpeg", "image/png", "image/webp", "image/gif");

    private final UserAvatarRepository avatars;
    private final UserRepository users;
    private final ProfilePrivacyService privacy;
    private final Clock clock;

    public AvatarService(UserAvatarRepository avatars, UserRepository users, ProfilePrivacyService privacy, Clock clock) {
        this.avatars = avatars;
        this.users = users;
        this.privacy = privacy;
        this.clock = clock;
    }

    public record AvatarImage(String contentType, byte[] data, Instant updatedAt) {}

    @Transactional
    public Instant setAvatar(AuthenticatedUser me, String contentType, byte[] data) {
        String ct = contentType == null ? "" : contentType.toLowerCase().trim();
        if (!ALLOWED.contains(ct)) throw new ApiException(ErrorCode.UNSUPPORTED_MEDIA_TYPE, "Use a JPEG, PNG, WebP or GIF image.");
        if (data.length == 0) throw ApiException.badRequest("The image is empty.");
        boolean gif = "image/gif".equals(ct);
        if (gif && !isGif(data)) throw new ApiException(ErrorCode.UNSUPPORTED_MEDIA_TYPE, "That file isn't a GIF.");
        if (data.length > (gif ? MAX_GIF_BYTES : MAX_BYTES))
            throw new ApiException(ErrorCode.PAYLOAD_TOO_LARGE, gif ? "Animated profile photos must be under 2 MB." : "Profile photos must be under 1 MB.");
        User u = users.findById(me.userId()).orElseThrow(() -> ApiException.notFound("User"));
        Instant now = clock.instant();
        avatars.findById(me.userId())
                .ifPresentOrElse(a -> a.replace(ct, data, now),
                        () -> avatars.save(new UserAvatar(me.userId(), ct, data, now)));
        u.markAvatar(now);
        users.save(u);
        return now;
    }

    /** Serves the photo bytes, enforcing the owner's photo-visibility setting. A viewer who may not see
     *  the photo gets a 404 — the same response as a missing photo, so the setting itself isn't leaked. */
    @Transactional(readOnly = true)
    public AvatarImage getAvatar(UUID userId, UUID viewerId) {
        if (!privacy.canSeePhoto(userId, viewerId)) throw ApiException.notFound("Avatar");
        UserAvatar a = avatars.findById(userId).orElseThrow(() -> ApiException.notFound("Avatar"));
        return new AvatarImage(a.getContentType(), a.getData(), a.getUpdatedAt());
    }

    @Transactional
    public void deleteAvatar(AuthenticatedUser me) {
        if (avatars.existsById(me.userId())) avatars.deleteById(me.userId());
        users.findById(me.userId()).ifPresent(u -> { u.clearAvatar(clock.instant()); users.save(u); });
    }

    /** The file really is a GIF ("GIF87a" / "GIF89a"), not something else labelled as one. */
    static boolean isGif(byte[] d) {
        return d.length >= 6 && d[0] == 'G' && d[1] == 'I' && d[2] == 'F' && d[3] == '8' && (d[4] == '7' || d[4] == '9') && d[5] == 'a';
    }

    /** Strong ETag for a photo version: changes whenever the photo is replaced. */
    public static String etagFor(Instant updatedAt) {
        return "\"a" + (updatedAt == null ? 0 : updatedAt.toEpochMilli()) + "\"";
    }

    /** True when the client's If-None-Match already names this version (also accepts a weak W/ form or a list). */
    public static boolean notModified(String ifNoneMatch, String etag) {
        if (ifNoneMatch == null || ifNoneMatch.isBlank() || etag == null) return false;
        for (String part : ifNoneMatch.split(",")) {
            String p = part.trim();
            if (p.startsWith("W/")) p = p.substring(2);
            if (p.equals(etag) || p.equals("*")) return true;
        }
        return false;
    }

    @Override public String domain() { return "avatar"; }

    @Override
    @Transactional
    public void eraseUserData(UUID userId) {
        if (avatars.existsById(userId)) avatars.deleteById(userId);
    }
}
