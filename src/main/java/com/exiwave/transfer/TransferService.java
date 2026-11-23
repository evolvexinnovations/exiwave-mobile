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
    private static final int MAX_OPEN_SESSIONS = 50;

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
                               String purpose, UUID statusId) {}

    @Transactional
    public TransferView create(AuthenticatedUser me, CreateTransfer req) {
        rateLimiter.check("xfer:create:" + me.userId(), 120, Duration.ofHours(1));
        if (req.forStatus()) {
            if (req.recipientUserId() != null || req.groupId() != null) throw ApiException.badRequest("A status media transfer has no recipient or group.");
        } else if ((req.recipientUserId() == null) == (req.groupId() == null)) throw ApiException.badRequest("Specify a recipient or a group.");
        if (req.size() > props.transfer().maxBytes()) throw new ApiException(ErrorCode.PAYLOAD_TOO_LARGE, "The file exceeds the relay limit of " + props.transfer().maxBytes() + " bytes.");
        if (!props.transfer().allowedContentTypes().contains(req.contentType().toLowerCase())) throw new ApiException(ErrorCode.UNSUPPORTED_MEDIA_TYPE, "This file type is not supported.");
        if (sessions.countBySenderIdAndStateIn(me.userId(), List.of("CREATED", "READY")) >= MAX_OPEN_SESSIONS) throw ApiException.badRequest("Too many open transfers.");
        if (req.forStatus()) {
            // Audience is decided when the status is posted; until then only the uploader can touch it.
        } else if (req.recipientUserId() != null) {
            var decision = authz.authorize(me.userId(), req.recipientUserId(), Channel.MESSAGE);
            // Says which privacy setting refused it (e.g. "selected contacts only"), never revealing a block (row 117).
            if (!decision.authorized()) throw com.exiwave.privacy.MessageDenial.exception(decision);
        } else if (!groups.canPost(req.groupId(), me.userId())) {
            throw new ApiException(ErrorCode.PERMISSION_DENIED, "You can't post to this group.");
        }
        Instant now = clock.instant();
        TransferSession s = new TransferSession(me.userId(), req.recipientUserId(), req.groupId(), sanitize(req.fileName()),
                req.contentType().toLowerCase(), req.size(), req.checksumSha256() == null ? null : req.checksumSha256().toLowerCase(), now, now.plus(props.transfer().sessionTtl()));
        if (req.forStatus()) s.markStatusPurpose();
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
            blobs.delete(s.getId());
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
        rateLimiter.check("xfer:download:" + me.userId(), 300, Duration.ofHours(1));
        byte[] data = blobs.get(sessionId).orElseThrow(() -> ApiException.invalidState("The content is no longer available."));
        s.downloaded();
        sessions.save(s);
        if (isDirectParty(me, s)) deviceDownloads.record(sessionId, me.deviceId(), clock.instant());
        metrics.counter("exiwave.transfer.downloaded").increment();
        return new Downloaded(s.getFileName(), s.getContentType(), data);
    }

    public record Downloaded(String fileName, String contentType, byte[] data) {}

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
        if (isDirectRecipient(me, s)) {
            deviceDownloads.record(sessionId, me.deviceId(), clock.instant());
            // Every device of the recipient AND every other device of the sender (their linked web, a second
            // phone) must have it first — otherwise the sender's own ExiWave Web shows "not ready" for a sticker,
            // GIF or photo they sent from the phone.
            if (!deviceDownloads.allDevicesHave(sessionId, me.userId()) || !deviceDownloads.allDevicesHave(sessionId, s.getSenderId())) return view(s);
        }
        blobs.delete(sessionId);
        if (s.getSenderId().equals(me.userId()) && "CREATED".equals(s.getState())) s.cancel(); else s.complete(clock.instant());
        return view(sessions.save(s));
    }

    @Transactional
    public int expire(int batch) {
        Instant now = clock.instant();
        int n = 0;
        for (TransferSession s : sessions.findExpired(now, PageRequest.of(0, batch))) {
            blobs.delete(s.getId());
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
                s.getPurpose().toLowerCase(), s.getStatusId());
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
