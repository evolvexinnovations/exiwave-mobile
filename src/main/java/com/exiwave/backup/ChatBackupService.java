package com.exiwave.backup;

import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import com.exiwave.common.lifecycle.AccountDataEraser;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Pattern;

/**
 * Encrypted chat backups. The device encrypts everything with a key the server never sees; this service
 * only stores and returns opaque bytes for the authenticated user's own account. One manifest per user
 * ({@link ChatBackup}) plus many media objects ({@link ChatBackupMedia}) keyed by a client-chosen id.
 */
@Service
public class ChatBackupService implements AccountDataEraser {
    static final long MAX_MANIFEST_BYTES = 64L * 1024 * 1024; // 64 MiB
    static final long MAX_MEDIA_BYTES = 26_214_400; // 25 MiB, same as the transfer relay
    static final long MAX_MEDIA_OBJECTS = 20_000;
    static final Pattern MEDIA_ID = Pattern.compile("^[A-Za-z0-9._-]{1,128}$");
    static final String DEFAULT_CONTENT_TYPE = "application/octet-stream";

    private final ChatBackupRepository backups;
    private final ChatBackupMediaRepository media;
    private final Clock clock;
    private final RateLimiter rateLimiter;

    public ChatBackupService(ChatBackupRepository backups, ChatBackupMediaRepository media, Clock clock, RateLimiter rateLimiter) {
        this.backups = backups;
        this.media = media;
        this.clock = clock;
        this.rateLimiter = rateLimiter;
    }

    public record BackupInfo(boolean exists, Instant updatedAt, long sizeBytes, long mediaCount, long mediaBytes) {}
    public record Blob(String contentType, byte[] data, Instant updatedAt) {}

    @Transactional(readOnly = true)
    public BackupInfo info(AuthenticatedUser me) {
        return infoFor(me.userId());
    }

    private BackupInfo infoFor(UUID userId) {
        long count = media.countByIdUserId(userId);
        long bytes = media.totalMediaBytes(userId);
        return backups.findById(userId)
                .map(b -> new BackupInfo(true, b.getUpdatedAt(), b.getSizeBytes(), count, bytes))
                .orElseGet(() -> new BackupInfo(false, null, 0, count, bytes));
    }

    @Transactional
    public BackupInfo putManifest(AuthenticatedUser me, String contentType, byte[] data) {
        if (data == null || data.length == 0) throw ApiException.badRequest("The backup is empty.");
        if (data.length > MAX_MANIFEST_BYTES) throw new ApiException(ErrorCode.PAYLOAD_TOO_LARGE, "The backup exceeds the size limit.");
        rateLimiter.check("backup:put:" + me.userId(), 60, Duration.ofHours(1));
        String ct = contentType == null || contentType.isBlank() ? DEFAULT_CONTENT_TYPE : contentType.trim();
        Instant now = clock.instant();
        backups.findById(me.userId())
                .ifPresentOrElse(b -> b.replace(ct, data, now),
                        () -> backups.save(new ChatBackup(me.userId(), ct, data, now)));
        return infoFor(me.userId());
    }

    @Transactional(readOnly = true)
    public Blob getManifest(AuthenticatedUser me) {
        ChatBackup b = backups.findById(me.userId()).orElseThrow(() -> ApiException.notFound("Backup"));
        return new Blob(b.getContentType(), b.getData(), b.getUpdatedAt());
    }

    @Transactional
    public void deleteAll(AuthenticatedUser me) {
        eraseUserData(me.userId());
    }

    @Transactional
    public Map<String, Object> putMedia(AuthenticatedUser me, String mediaId, byte[] data) {
        String id = validMediaId(mediaId);
        if (data == null || data.length == 0) throw ApiException.badRequest("The media object is empty.");
        if (data.length > MAX_MEDIA_BYTES) throw new ApiException(ErrorCode.PAYLOAD_TOO_LARGE, "The media object exceeds the size limit.");
        rateLimiter.check("backup:media:" + me.userId(), 2000, Duration.ofHours(1));
        ChatBackupMediaId key = new ChatBackupMediaId(me.userId(), id);
        Instant now = clock.instant();
        media.findById(key).ifPresentOrElse(m -> m.replace(data, now), () -> {
            if (media.countByIdUserId(me.userId()) >= MAX_MEDIA_OBJECTS) throw ApiException.badRequest("Backup media limit reached.");
            media.save(new ChatBackupMedia(key, data, now));
        });
        return Map.of("mediaId", id, "sizeBytes", (long) data.length);
    }

    @Transactional(readOnly = true)
    public byte[] getMedia(AuthenticatedUser me, String mediaId) {
        return media.findById(new ChatBackupMediaId(me.userId(), validMediaId(mediaId)))
                .map(ChatBackupMedia::getData)
                .orElseThrow(() -> ApiException.notFound("Backup media"));
    }

    @Transactional(readOnly = true)
    public List<String> listMediaIds(AuthenticatedUser me) {
        return media.mediaIds(me.userId());
    }

    @Transactional
    public void deleteMedia(AuthenticatedUser me, String mediaId) {
        ChatBackupMediaId key = new ChatBackupMediaId(me.userId(), validMediaId(mediaId));
        if (media.existsById(key)) media.deleteById(key);
    }

    private static String validMediaId(String mediaId) {
        if (mediaId == null || !MEDIA_ID.matcher(mediaId).matches()) throw ApiException.badRequest("Invalid media id.");
        return mediaId;
    }

    @Override public String domain() { return "chat-backup"; }

    @Override
    @Transactional
    public void eraseUserData(UUID userId) {
        if (backups.existsById(userId)) backups.deleteById(userId);
        media.deleteAllForUser(userId);
    }
}
