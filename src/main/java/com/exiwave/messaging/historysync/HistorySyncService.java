package com.exiwave.messaging.historysync;

import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import com.exiwave.common.events.DomainEvents;
import com.exiwave.common.lifecycle.AccountDataEraser;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.identity.Device;
import com.exiwave.identity.DeviceRepository;
import jakarta.validation.constraints.*;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Hands recent chat history from one of a user's devices (the phone) to another of their devices (a newly linked
 * ExiWave Web), like WhatsApp does when you link a computer. End-to-end: the bundle is encrypted on the phone with a
 * fresh key, and that key is sealed to the target device's public keys — the server stores only opaque bytes,
 * deletes them as soon as the target has imported them, and after 24 hours in any case.
 * Only devices of the same account can send or receive; the target must be another active device of that account.
 */
@Service
public class HistorySyncService implements AccountDataEraser {
    public static final int MAX_CHUNK_BYTES = 1024 * 1024;
    public static final int MAX_CHUNKS = 64;              // up to 64 MiB of encrypted history
    public static final Duration TTL = Duration.ofHours(24);

    private final HistorySyncRepositories.Syncs syncs;
    private final HistorySyncRepositories.Chunks chunks;
    private final DeviceRepository devices;
    private final ApplicationEventPublisher events;
    private final RateLimiter rateLimiter;
    private final Clock clock;

    public HistorySyncService(HistorySyncRepositories.Syncs syncs, HistorySyncRepositories.Chunks chunks, DeviceRepository devices,
                              ApplicationEventPublisher events, RateLimiter rateLimiter, Clock clock) {
        this.syncs = syncs; this.chunks = chunks; this.devices = devices; this.events = events; this.rateLimiter = rateLimiter; this.clock = clock;
    }

    public record Create(@NotNull UUID toDeviceId, @NotBlank @Size(max = 8192) String sealedKey,
                         @Min(1) @Max(MAX_CHUNKS) int totalChunks, @Min(1) @Max((long) MAX_CHUNKS * MAX_CHUNK_BYTES) long totalBytes) {}
    public record SyncView(UUID id, UUID fromDeviceId, UUID toDeviceId, String sealedKey, int totalChunks, long totalBytes, String state,
                           Instant createdAt, Instant expiresAt) {}

    @Transactional
    public SyncView create(AuthenticatedUser me, Create req) {
        rateLimiter.check("history:create:" + me.userId(), 10, Duration.ofHours(1));
        if (req.toDeviceId().equals(me.deviceId())) throw ApiException.badRequest("Pick another device.");
        Device target = devices.findByIdAndUserId(req.toDeviceId(), me.userId()).filter(Device::isActive)
                .orElseThrow(() -> ApiException.notFound("Device"));
        Instant now = clock.instant();
        // One pending hand-over per target device: a new one replaces an unfinished/unimported one.
        for (HistorySync old : syncs.findByToDeviceId(target.getId())) { chunks.deleteBySyncId(old.getId()); syncs.delete(old); }
        HistorySync s = syncs.save(new HistorySync(me.userId(), me.deviceId(), target.getId(), req.sealedKey(), req.totalChunks(), req.totalBytes(), now, now.plus(TTL)));
        return view(s);
    }

    /**
     * 24 Dec (tester row 2, "previous messages are not syncing in ExiWave Web"): a linked browser asks the phone to
     * hand over the chat history again (the hand-over used to run only once, right after linking, and failed
     * silently if the phone was busy or offline). The phone does the work — the server only relays the ask.
     * Returns how many phones were asked (0 = no phone is linked to this account, or none is reachable now).
     */
    public int request(AuthenticatedUser me) {
        rateLimiter.check("history:request:" + me.deviceId(), 6, Duration.ofHours(1));
        int asked = 0;
        for (Device d : devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(me.userId())) {
            if (d.getId().equals(me.deviceId()) || d.getPlatform() != com.exiwave.identity.Platform.ANDROID && d.getPlatform() != com.exiwave.identity.Platform.IOS) continue;
            events.publishEvent(new DomainEvents.RealtimeFrame(me.userId(), d.getId(), "history-sync.request", Map.of("deviceId", me.deviceId().toString())));
            asked++;
        }
        return asked;
    }

    @Transactional
    public void putChunk(AuthenticatedUser me, UUID id, int idx, byte[] data) {
        rateLimiter.check("history:chunk:" + me.deviceId(), 600, Duration.ofHours(1));
        HistorySync s = owned(me, id);
        if (s.getState() != HistorySync.State.UPLOADING) throw ApiException.invalidState("This history was already sent.");
        if (idx < 0 || idx >= s.getTotalChunks()) throw ApiException.badRequest("Chunk out of range.");
        if (data == null || data.length == 0) throw ApiException.badRequest("Empty chunk.");
        if (data.length > MAX_CHUNK_BYTES) throw new ApiException(ErrorCode.PAYLOAD_TOO_LARGE, "Chunk too large.");
        chunks.save(new HistorySyncChunk(id, idx, data));
    }

    /** All chunks uploaded: tell the target device it can import now. */
    @Transactional
    public SyncView complete(AuthenticatedUser me, UUID id) {
        HistorySync s = owned(me, id);
        if (chunks.countBySyncId(id) != s.getTotalChunks()) throw ApiException.invalidState("Some parts are still missing.");
        s.ready();
        syncs.save(s);
        events.publishEvent(new DomainEvents.RealtimeFrame(me.userId(), s.getToDeviceId(), "history-sync.ready", Map.of("id", id.toString())));
        return view(s);
    }

    /** For the target device: hand-overs ready to import. */
    @Transactional(readOnly = true)
    public List<SyncView> incoming(AuthenticatedUser me) {
        Instant now = clock.instant();
        return syncs.findByToDeviceIdAndStateOrderByCreatedAtDesc(me.deviceId(), HistorySync.State.READY).stream()
                .filter(s -> s.getUserId().equals(me.userId()) && !s.isExpired(now)).map(this::view).toList();
    }

    @Transactional(readOnly = true)
    public byte[] chunk(AuthenticatedUser me, UUID id, int idx) {
        rateLimiter.check("history:download:" + me.deviceId(), 600, Duration.ofHours(1));
        HistorySync s = forTarget(me, id);
        return chunks.findById(new HistorySyncChunk.Key(s.getId(), idx)).map(HistorySyncChunk::getData).orElseThrow(() -> ApiException.notFound("Chunk"));
    }

    /** Imported (target) or cancelled (sender): the bytes are deleted now. */
    @Transactional
    public void delete(AuthenticatedUser me, UUID id) {
        HistorySync s = syncs.findById(id).filter(x -> x.getUserId().equals(me.userId())
                && (x.getToDeviceId().equals(me.deviceId()) || x.getFromDeviceId().equals(me.deviceId()))).orElseThrow(() -> ApiException.notFound("History"));
        chunks.deleteBySyncId(s.getId());
        syncs.delete(s);
    }

    @Scheduled(fixedDelayString = "PT15M", initialDelayString = "PT2M")
    @Transactional
    public void purgeExpired() {
        Instant now = clock.instant();
        chunks.deleteExpired(now);
        syncs.deleteExpired(now);
    }

    private HistorySync owned(AuthenticatedUser me, UUID id) {
        HistorySync s = syncs.findById(id).filter(x -> x.getUserId().equals(me.userId()) && x.getFromDeviceId().equals(me.deviceId()))
                .orElseThrow(() -> ApiException.notFound("History"));
        if (s.isExpired(clock.instant())) throw ApiException.invalidState("This history hand-over expired.");
        return s;
    }
    private HistorySync forTarget(AuthenticatedUser me, UUID id) {
        HistorySync s = syncs.findById(id).filter(x -> x.getUserId().equals(me.userId()) && x.getToDeviceId().equals(me.deviceId())
                && x.getState() == HistorySync.State.READY).orElseThrow(() -> ApiException.notFound("History"));
        if (s.isExpired(clock.instant())) throw ApiException.notFound("History");
        return s;
    }
    private SyncView view(HistorySync s) {
        return new SyncView(s.getId(), s.getFromDeviceId(), s.getToDeviceId(), s.getSealedKey(), s.getTotalChunks(), s.getTotalBytes(), s.getState().name(), s.getCreatedAt(), s.getExpiresAt());
    }

    @Override public String domain() { return "history-sync"; }
    @Override @Transactional public void eraseUserData(UUID userId) { chunks.deleteByUserId(userId); syncs.deleteByUserId(userId); }
}
