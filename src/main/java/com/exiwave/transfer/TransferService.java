package com.exiwave.transfer;

import com.exiwave.common.config.ExiWaveProperties;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import com.exiwave.common.lifecycle.AccountDataEraser;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.groups.GroupMembershipQuery;
import com.exiwave.privacy.Channel;
import com.exiwave.privacy.CommunicationAuthorizationService;
import io.micrometer.core.instrument.MeterRegistry;
import jakarta.validation.constraints.*;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.security.MessageDigest;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.HexFormat;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

/**
 * Bounded temporary relay for attachments when direct device-to-device transfer is not possible.
 * Flow: sender creates a session (metadata validated, policy enforced) → uploads the encrypted bytes
 * once → recipient(s) download → sender or last download completes it → blob deleted. Unfinished
 * sessions expire after {@code transfer.session-ttl}. Filenames are sanitised; content is never logged.
 * Direct transfer (WebRTC data channel) is the client's preferred path; this is the fallback.
 */
@Service
public class TransferService implements AccountDataEraser {
    /**
     * 5 Dec (owner: "after continuously sending images we are unable to send any image"): the cap used to count
     * READY transfers too — files that uploaded fine and are only waiting for downloads. A group photo stays READY
     * for 24 h (only the sender may end it), so ~50 photos in a day blocked every further send with "Too many open
     * transfers". Now only unfinished uploads count, abandoned ones (no bytes after 15 min — a dropped connection)
     * are cancelled to make room, and the delivered-but-waiting files have a separate, generous bound.
     */
    private static final int MAX_OPEN_SESSIONS = 50;
    private static final int MAX_WAITING_SESSIONS = 2000;
    private static final Duration ABANDONED_AFTER = Duration.ofMinutes(15);
    /** 5 Dec: was 120 uploads / 300 downloads an hour — a busy group (10 photos at a time, web + phone fetching) hit it. */
    static final int CREATES_PER_HOUR = 600, DOWNLOADS_PER_HOUR = 3000;

    private final TransferRepositories.Sessions sessions;
    private final TransferBlobStore blobs;
    private final CommunicationAuthorizationService authz;
    private final GroupMembershipQuery groups;
    private final RateLimiter rateLimiter;
    private final ExiWaveProperties props;
    private final Clock clock;
    private final MeterRegistry metrics;
    private final StatusMediaAccess statusAccess;
    private final DeviceDownloads deviceDownloads;
    /** Large status videos (TC-151); DISABLED = relay only. Set by Spring; tests may set it. */
    private LargeObjectStore large = LargeObjectStore.DISABLED;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    public void setLargeObjectStore(LargeObjectStore large) { this.large = large == null ? LargeObjectStore.DISABLED : large; }

    /** Presigned URLs live this long: enough for a slow 60 s video upload, short enough to be useless later. */
    static final Duration PART_URL_TTL = Duration.ofMinutes(60);
    static final Duration GET_URL_TTL = Duration.ofMinutes(10);

    public TransferService(TransferRepositories.Sessions sessions, TransferBlobStore blobs, CommunicationAuthorizationService authz,
                           GroupMembershipQuery groups, RateLimiter rateLimiter, ExiWaveProperties props, Clock clock, MeterRegistry metrics,
                           StatusMediaAccess statusAccess) {
        this(sessions, blobs, authz, groups, rateLimiter, props, clock, metrics, statusAccess, DeviceDownloads.SINGLE_DEVICE);
    }

    @org.springframework.beans.factory.annotation.Autowired
    public TransferService(TransferRepositories.Sessions sessions, TransferBlobStore blobs, CommunicationAuthorizationService authz,
                           GroupMembershipQuery groups, RateLimiter rateLimiter, ExiWaveProperties props, Clock clock, MeterRegistry metrics,
                           StatusMediaAccess statusAccess, DeviceDownloads deviceDownloads) {
        this.deviceDownloads = deviceDownloads;
        this.sessions = sessions;
        this.blobs = blobs;
        this.authz = authz;
        this.groups = groups;
        this.rateLimiter = rateLimiter;
        this.props = props;
        this.clock = clock;
        this.metrics = metrics;
        this.statusAccess = statusAccess;
    }

    /**
     * {@code purpose}: omitted/"chat" = a message attachment (needs a recipient or a group);
     * "status" = a status photo/video (no recipient: it is pinned to a status on POST /status, and only
     * the status audience may download it from then on).
     */
    public record CreateTransfer(UUID recipientUserId, UUID groupId, @NotBlank @Size(max = 255) String fileName,
                                 @NotBlank @Size(max = 100) String contentType, @Min(1) long size,
                                 @Pattern(regexp = "[0-9a-fA-F]{64}") String checksumSha256,
                                 @Pattern(regexp = "chat|status") String purpose) {
        /** Chat attachment (the original shape). */
        public CreateTransfer(UUID recipientUserId, UUID groupId, String fileName, String contentType, long size, String checksumSha256) {
            this(recipientUserId, groupId, fileName, contentType, size, checksumSha256, null);
        }
        public boolean forStatus() { return "status".equals(purpose); }
    }
    public record TransferView(UUID id, UUID senderId, UUID recipientUserId, UUID groupId, String fileName, String contentType, long declaredSize,
                               long receivedSize, String checksumSha256, String state, Instant createdAt, Instant expiresAt, long maxBytes,
                               String purpose, UUID statusId, String storage, long largeMaxBytes) {}

    /** What the app may send: the relay limit for everything, and the larger limit for status videos when storage is on. */
    public record Limits(long relayMaxBytes, long statusVideoMaxBytes, long partSize) {}
    public Limits limits() {
        return new Limits(props.transfer().maxBytes(), large.enabled() ? Math.max(large.maxBytes(), props.transfer().maxBytes()) : props.transfer().maxBytes(), large.partSize());
    }

    /** One part of a direct-to-storage upload: PUT the bytes to {@code url}, keep the ETag response header. */
    public record PartUrl(int partNumber, String url, long offset, long length) {}
    public record LargeUploadPlan(UUID transferId, long partSize, List<PartUrl> parts, Instant urlsExpireAt) {}
    public record CompleteLarge(@NotNull @Size(min = 1, max = 10000) List<@jakarta.validation.Valid PartDone> parts) {}
    public record PartDone(@Min(1) @Max(10000) int partNumber, @NotBlank @Size(max = 128) String etag) {}
    public record DownloadLink(String url, Instant expiresAt) {}

    @Transactional
    public TransferView create(AuthenticatedUser me, CreateTransfer req) {
        rateLimiter.check("xfer:create:" + me.userId(), CREATES_PER_HOUR, Duration.ofHours(1));
        if (req.forStatus()) {
            if (req.recipientUserId() != null || req.groupId() != null) throw ApiException.badRequest("A status media transfer has no recipient or group.");
        } else if ((req.recipientUserId() == null) == (req.groupId() == null)) throw ApiException.badRequest("Specify a recipient or a group.");
        // Status media above the relay limit goes straight to private storage (TC-151), within its own cap.
        boolean toStorage = req.forStatus() && req.size() > props.transfer().maxBytes() && large.enabled() && req.size() <= large.maxBytes();
        if (req.size() > props.transfer().maxBytes() && !toStorage) {
            long cap = req.forStatus() && large.enabled() ? large.maxBytes() : props.transfer().maxBytes();
            throw new ApiException(ErrorCode.PAYLOAD_TOO_LARGE, "The file exceeds the limit of " + cap + " bytes.");
        }
        if (!props.transfer().allowedContentTypes().contains(req.contentType().toLowerCase())) throw new ApiException(ErrorCode.UNSUPPORTED_MEDIA_TYPE, "This file type is not supported.");
        if (sessions.countBySenderIdAndStateIn(me.userId(), List.of("CREATED")) >= MAX_OPEN_SESSIONS) {
            for (TransferSession old : sessions.findAbandoned(me.userId(), clock.instant().minus(ABANDONED_AFTER), PageRequest.of(0, MAX_OPEN_SESSIONS))) {
                deleteContent(old);
                old.cancel();
                sessions.save(old);
            }
            if (sessions.countBySenderIdAndStateIn(me.userId(), List.of("CREATED")) >= MAX_OPEN_SESSIONS)
                throw ApiException.rateLimited();
        }
        if (sessions.countBySenderIdAndStateIn(me.userId(), List.of("READY")) >= MAX_WAITING_SESSIONS) throw ApiException.rateLimited();
        if (req.forStatus()) {
            // Audience is decided when the status is posted; until then only the uploader can touch it.
        } else if (req.recipientUserId() != null && req.recipientUserId().equals(me.userId())) {
            // "Message yourself": no contact rule applies to yourself (same as text messages and key bundles). Before,
            // every photo, voice note or file sent to yourself was refused "You can't message this person right now"
            // (seen on a phone, 1 Dec).
        } else if (req.recipientUserId() != null) {
            var decision = authz.authorize(me.userId(), req.recipientUserId(), Channel.MESSAGE);
            // Says which privacy setting refused it (e.g. "selected contacts only"), never revealing a block (row 117).
            // 15 Dec: blocked by the recipient → the upload goes ahead (the message that points at it is never
            // delivered, see MessagingService), so a photo looks sent exactly like a text does.
            if (!decision.authorized() && decision.reason() != com.exiwave.privacy.Decision.Reason.BLOCKED_BY_RECIPIENT)
                throw com.exiwave.privacy.MessageDenial.exception(decision);
        } else if (!groups.canPost(req.groupId(), me.userId())) {
            throw new ApiException(ErrorCode.PERMISSION_DENIED, "You can't post to this group.");
        }
        Instant now = clock.instant();
        TransferSession s = new TransferSession(me.userId(), req.recipientUserId(), req.groupId(), sanitize(req.fileName()),
                req.contentType().toLowerCase(), req.size(), req.checksumSha256() == null ? null : req.checksumSha256().toLowerCase(), now, now.plus(props.transfer().sessionTtl()));
        if (req.forStatus()) s.markStatusPurpose();
        if (toStorage) s.markLarge();
        s = sessions.save(s);
        metrics.counter("exiwave.transfer.created").increment();
        return view(s);
    }

    // ---- status media (called by the status module) ----

    /**
     * Bind an uploaded STATUS transfer of {@code owner} to a freshly created status, keeping the blob
     * alive until {@code statusExpiresAt} (the status' own 24 h expiry). Rejects transfers that are
     * someone else's, not for status, not uploaded yet, or already pinned to another status.
     */
    @Transactional
    public void pinToStatus(UUID owner, UUID transferId, UUID statusId, Instant statusExpiresAt) {
        TransferSession s = sessions.findById(transferId).filter(x -> x.getSenderId().equals(owner)).orElseThrow(() -> ApiException.badRequest("Media upload not found."));
        if (!s.isStatusMedia()) throw ApiException.badRequest("This upload is not a status media upload.");
        if (!"READY".equals(s.getState())) throw ApiException.invalidState("Upload the media before posting the status.");
        if (s.getStatusId() != null && !s.getStatusId().equals(statusId)) throw ApiException.invalidState("This media already belongs to another status.");
        if (s.getExpiresAt().isBefore(clock.instant())) throw ApiException.invalidState("The media upload has expired.");
        s.pinToStatus(statusId, statusExpiresAt);
        sessions.save(s);
    }

    /** Free the blobs of the transfers pinned to these statuses now (status deleted early or expired). */
    @Transactional
    public int releaseStatusMedia(List<UUID> statusIds) {
        if (statusIds.isEmpty()) return 0;
        int n = 0;
        for (TransferSession s : sessions.findByStatusIdIn(statusIds)) {
            deleteContent(s);
            if (!"COMPLETED".equals(s.getState())) s.expire();
            sessions.save(s);
            n++;
        }
        return n;
    }

    @Transactional
    public TransferView upload(AuthenticatedUser me, UUID sessionId, byte[] data) {
        TransferSession s = sessions.findById(sessionId).orElseThrow(() -> ApiException.notFound("Transfer"));
        if (!s.getSenderId().equals(me.userId())) throw ApiException.notFound("Transfer");
        if (!"CREATED".equals(s.getState())) throw ApiException.invalidState("The transfer already has content.");
        if (s.getExpiresAt().isBefore(clock.instant())) throw ApiException.invalidState("The transfer has expired.");
        if (s.isLarge()) throw ApiException.badRequest("Upload this file in parts (POST /transfers/{id}/parts).");
        if (data.length != s.getDeclaredSize()) throw ApiException.badRequest("Uploaded size does not match the declared size.");
        String digest = sha256(data);
        if (s.getChecksum() != null && !s.getChecksum().equals(digest)) throw ApiException.badRequest("Checksum mismatch.");
        blobs.put(s.getId(), data);
        s.uploaded(data.length, digest);
        // The uploading device already has the file; the sender's OTHER devices (e.g. a linked ExiWave Web)
        // still need it, so the relay copy is kept until they fetched it too (see complete()).
        if (isDirectChat(s)) deviceDownloads.record(s.getId(), me.deviceId(), clock.instant());
        metrics.counter("exiwave.transfer.uploaded").increment();
        metrics.summary("exiwave.transfer.bytes").record(data.length);
        return view(sessions.save(s));
    }

    @Transactional(readOnly = true)
    public TransferView get(AuthenticatedUser me, UUID sessionId) {
        return view(authorized(me, sessionId));
    }

    @Transactional
    public Downloaded download(AuthenticatedUser me, UUID sessionId) {
        TransferSession s = authorized(me, sessionId);
        if (!"READY".equals(s.getState())) throw ApiException.invalidState("The transfer is not ready.");
        rateLimiter.check("xfer:download:" + me.userId(), DOWNLOADS_PER_HOUR, Duration.ofHours(1));
        if (s.isLarge()) {
            // Older app versions download through the API: stream it from storage (never fully in memory).
            java.io.InputStream in = large.open(LargeObjectStore.keyOf(s.getId()));
            s.downloaded();
            sessions.save(s);
            metrics.counter("exiwave.transfer.downloaded").increment();
            return new Downloaded(s.getFileName(), s.getContentType(), null, in, s.getReceivedSize());
        }
        byte[] data = blobs.get(sessionId).orElseThrow(() -> ApiException.invalidState("The content is no longer available."));
        s.downloaded();
        sessions.save(s);
        if (isDirectParty(me, s)) deviceDownloads.record(sessionId, me.deviceId(), clock.instant());
        metrics.counter("exiwave.transfer.downloaded").increment();
        return new Downloaded(s.getFileName(), s.getContentType(), data);
    }

    public record Downloaded(String fileName, String contentType, byte[] data, java.io.InputStream stream, long size) {
        public Downloaded(String fileName, String contentType, byte[] data) { this(fileName, contentType, data, null, data == null ? 0 : data.length); }
    }

    // ---- large status videos straight to storage (TC-151) ----

    /** Start (or restart after a failure) the part upload: presigned PUT URLs for every part. Sender only. */
    @Transactional
    public LargeUploadPlan startLarge(AuthenticatedUser me, UUID sessionId) {
        TransferSession s = ownLargeOpen(me, sessionId);
        rateLimiter.check("xfer:large:" + me.userId(), 60, Duration.ofHours(1));
        String key = LargeObjectStore.keyOf(s.getId());
        // A retry starts clean: never two open uploads for one transfer.
        if (s.getUploadId() != null) large.abortMultipart(key, s.getUploadId());
        String uploadId = large.startMultipart(key);
        s.largeUploadStarted(uploadId);
        sessions.save(s);
        long part = large.partSize();
        int n = LargeObjectStore.partCount(s.getDeclaredSize(), part);
        List<PartUrl> urls = new java.util.ArrayList<>(n);
        for (int i = 1; i <= n; i++) {
            long offset = (long) (i - 1) * part;
            urls.add(new PartUrl(i, large.presignPart(key, uploadId, i, PART_URL_TTL).toString(), offset, Math.min(part, s.getDeclaredSize() - offset)));
        }
        metrics.counter("exiwave.transfer.large.started").increment();
        return new LargeUploadPlan(s.getId(), part, urls, clock.instant().plus(PART_URL_TTL));
    }

    /** All parts are up: assemble them, check the size, and the transfer is READY like a relayed one. */
    @Transactional
    public TransferView completeLarge(AuthenticatedUser me, UUID sessionId, CompleteLarge req) {
        TransferSession s = ownLargeOpen(me, sessionId);
        if (s.getUploadId() == null) throw ApiException.invalidState("Start the upload first.");
        int expected = LargeObjectStore.partCount(s.getDeclaredSize(), large.partSize());
        java.util.Set<Integer> numbers = new java.util.HashSet<>();
        for (PartDone p : req.parts()) numbers.add(p.partNumber());
        if (numbers.size() != req.parts().size() || numbers.size() != expected) throw ApiException.badRequest("Every part must be uploaded exactly once.");
        String key = LargeObjectStore.keyOf(s.getId());
        large.completeMultipart(key, s.getUploadId(), req.parts().stream().map(p -> new LargeObjectStore.Part(p.partNumber(), p.etag())).toList());
        long size = large.size(key);
        if (size != s.getDeclaredSize()) {
            large.delete(key);
            throw ApiException.badRequest("Uploaded size does not match the declared size.");
        }
        s.largeUploadStarted(null);
        s.uploaded(size, null);
        metrics.counter("exiwave.transfer.uploaded").increment();
        metrics.summary("exiwave.transfer.bytes").record(size);
        return view(sessions.save(s));
    }

    /** The person cancelled: drop the parts uploaded so far and end the transfer. */
    @Transactional
    public TransferView abortLarge(AuthenticatedUser me, UUID sessionId) {
        TransferSession s = sessions.findById(sessionId).filter(x -> x.getSenderId().equals(me.userId())).orElseThrow(() -> ApiException.notFound("Transfer"));
        if (!s.isLarge()) throw ApiException.badRequest("Not a large upload.");
        if (!"CREATED".equals(s.getState())) return view(s);
        deleteContent(s);
        s.largeUploadStarted(null);
        s.cancel();
        return view(sessions.save(s));
    }

    /** A short-lived direct download URL for a large transfer (same access check as a download); null for relay ones. */
    @Transactional
    public DownloadLink downloadLink(AuthenticatedUser me, UUID sessionId) {
        TransferSession s = authorized(me, sessionId);
        if (!"READY".equals(s.getState())) throw ApiException.invalidState("The transfer is not ready.");
        if (!s.isLarge()) return new DownloadLink(null, null);
        rateLimiter.check("xfer:download:" + me.userId(), DOWNLOADS_PER_HOUR, Duration.ofHours(1));
        s.downloaded();
        sessions.save(s);
        metrics.counter("exiwave.transfer.downloaded").increment();
        return new DownloadLink(large.presignGet(LargeObjectStore.keyOf(s.getId()), GET_URL_TTL).toString(), clock.instant().plus(GET_URL_TTL));
    }

    private TransferSession ownLargeOpen(AuthenticatedUser me, UUID sessionId) {
        TransferSession s = sessions.findById(sessionId).filter(x -> x.getSenderId().equals(me.userId())).orElseThrow(() -> ApiException.notFound("Transfer"));
        if (!s.isLarge()) throw ApiException.badRequest("Not a large upload.");
        if (!"CREATED".equals(s.getState())) throw ApiException.invalidState("The transfer already has content.");
        if (s.getExpiresAt().isBefore(clock.instant())) throw ApiException.invalidState("The transfer has expired.");
        return s;
    }

    /** Free the bytes wherever they are (relay table, storage object, an unfinished multipart upload). */
    private void deleteContent(TransferSession s) {
        blobs.delete(s.getId());
        if (s.isLarge()) {
            String key = LargeObjectStore.keyOf(s.getId());
            try { large.abortMultipart(key, s.getUploadId()); large.delete(key); } catch (RuntimeException ignored) { /* bucket lifecycle cleans up */ }
        }
    }

    /**
     * Sender or recipient marks it done. The sender ends it at once. The recipient's "done" counts for
     * THIS device only: the relay copy is deleted once every active device of the recipient has it, so
     * a phone finishing never removes a file a linked web device still has to fetch.
     */
    @Transactional
    public TransferView complete(AuthenticatedUser me, UUID sessionId) {
        TransferSession s = authorized(me, sessionId);
        if ((s.getGroupId() != null || s.isStatusMedia()) && !s.getSenderId().equals(me.userId())) {
            // In groups and for status media only the sender ends the session (others may still need it); expiry bounds it anyway.
            return view(s);
        }
        if (isSelfTransfer(s) && "READY".equals(s.getState())) {
            // "Message yourself": you are sender and recipient — keep it until every one of your devices has it
            // (a linked ExiWave Web shows it too). An unfinished upload is still cancelled below.
            deviceDownloads.record(sessionId, me.deviceId(), clock.instant());
            if (!deviceDownloads.allDevicesHave(sessionId, me.userId())) return view(s);
        } else if (isDirectRecipient(me, s)) {
            deviceDownloads.record(sessionId, me.deviceId(), clock.instant());
            // Every device of the recipient AND every other device of the sender (their linked web, a second
            // phone) must have it first — otherwise the sender's own ExiWave Web shows "not ready" for a sticker,
            // GIF or photo they sent from the phone.
            if (!deviceDownloads.allDevicesHave(sessionId, me.userId()) || !deviceDownloads.allDevicesHave(sessionId, s.getSenderId())) return view(s);
        }
        deleteContent(s);
        if (s.getSenderId().equals(me.userId()) && "CREATED".equals(s.getState())) s.cancel(); else s.complete(clock.instant());
        return view(sessions.save(s));
    }

    @Transactional
    public int expire(int batch) {
        Instant now = clock.instant();
        int n = 0;
        for (TransferSession s : sessions.findExpired(now, PageRequest.of(0, batch))) {
            deleteContent(s);
            s.expire();
            sessions.save(s);
            n++;
        }
        List<UUID> old = sessions.findFinishedBefore(now.minus(Duration.ofDays(7)), PageRequest.of(0, batch));
        if (!old.isEmpty()) { old.forEach(blobs::delete); n += sessions.deleteByIds(old); }
        if (n > 0) metrics.counter("exiwave.transfer.expired").increment(n);
        return n;
    }

    private TransferSession authorized(AuthenticatedUser me, UUID sessionId) {
        TransferSession s = sessions.findById(sessionId).orElseThrow(() -> ApiException.notFound("Transfer"));
        boolean ok = s.getSenderId().equals(me.userId())
                || (s.getRecipientUserId() != null && s.getRecipientUserId().equals(me.userId()))
                || (s.getGroupId() != null && groups.isMember(s.getGroupId(), me.userId()))
                || (s.getStatusId() != null && statusAccess.canViewStatus(s.getStatusId(), me.userId()));
        if (!ok) throw ApiException.notFound("Transfer");
        return s;
    }

    /** Strips path separators and control characters; keeps a bounded, display-safe name. */
    static String sanitize(String name) {
        String n = name.replace('\\', '/');
        n = n.substring(n.lastIndexOf('/') + 1);
        n = n.replaceAll("[\\p{Cntrl}]", "").replaceAll("^\\.+", "").trim();
        if (n.isEmpty()) n = "file";
        return n.length() > 255 ? n.substring(n.length() - 255) : n;
    }

    static String sha256(byte[] data) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(data));
        } catch (java.security.NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    private TransferView view(TransferSession s) {
        return new TransferView(s.getId(), s.getSenderId(), s.getRecipientUserId(), s.getGroupId(), s.getFileName(), s.getContentType(),
                s.getDeclaredSize(), s.getReceivedSize(), s.getChecksum(), s.getState(), s.getCreatedAt(), s.getExpiresAt(), props.transfer().maxBytes(),
                s.getPurpose().toLowerCase(), s.getStatusId(), s.isLarge() ? "s3" : "relay", large.enabled() ? large.maxBytes() : 0);
    }

    @Override
    public String domain() { return "transfer"; }

    /** A one-to-one chat attachment (not a group's, not status media). */
    private static boolean isDirectChat(TransferSession s) {
        return s.getGroupId() == null && !s.isStatusMedia() && s.getRecipientUserId() != null;
    }

    /** The recipient, or the sender on another of their devices, of a one-to-one chat attachment. */
    private static boolean isDirectParty(AuthenticatedUser me, TransferSession s) {
        return isDirectChat(s) && (me.userId().equals(s.getRecipientUserId()) || me.userId().equals(s.getSenderId()));
    }

    private static boolean isSelfTransfer(TransferSession s) {
        return s.getGroupId() == null && !s.isStatusMedia() && s.getSenderId().equals(s.getRecipientUserId());
    }

    private static boolean isDirectRecipient(AuthenticatedUser me, TransferSession s) {
        return s.getGroupId() == null && !s.isStatusMedia() && me.userId().equals(s.getRecipientUserId()) && !me.userId().equals(s.getSenderId());
    }

    @Override
    public void eraseUserData(UUID userId) {
        List<UUID> ids = sessions.idsInvolving(userId);
        ids.forEach(blobs::delete);
        if (!ids.isEmpty()) sessions.deleteByIds(ids);
    }
}
