package com.exiwave.transfer;

import com.exiwave.calls.CallService;
import com.exiwave.calls.dto.CallDtos.LiveKitAccess;
import com.exiwave.common.crypto.Hashing;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import io.micrometer.core.instrument.MeterRegistry;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * "Transfer chats" between two phones of the SAME account (WhatsApp-style): the old phone gets a 6-digit code,
 * the new phone (signed in to the same account) enters or scans it, and the encrypted chat package flows
 * phone↔phone through a short-lived LiveKit data room — never stored on any server. Sessions live 30 minutes and
 * only the same account can join.
 *
 * TC-301: this used to be the "Wave" service, which also sent files to OTHER people by code. That file sharing is
 * discontinued: there is no way left to start a session for another person, and a code can only be joined by the
 * account that created it. Sessions are in memory only (no tables, no stored files, nothing to clean up).
 */
@Service
public class ChatTransferService {
    public record Session(String code, UUID ownerId, Instant createdAt, Instant expiresAt, long size) {}
    public record StartResult(String code, Instant expiresAt, LiveKitAccess livekit) {}
    public record JoinResult(String fileName, long size, UUID senderId, LiveKitAccess livekit) {}

    /** What every old app gets when it tries the discontinued Wave file sharing. */
    public static final String WAVE_DISCONTINUED = "Wave file sharing has been discontinued. Send files in a chat instead.";
    private static final Duration TTL = Duration.ofMinutes(30);
    private static final long MAX_BYTES = 200L * 1024 * 1024;
    private final Map<String, Session> sessions = new ConcurrentHashMap<>();
    private final Map<String, UUID> claimed = new ConcurrentHashMap<>();
    private final CallService calls;
    private final RateLimiter rateLimiter;
    private final Clock clock;
    private final MeterRegistry metrics;

    public ChatTransferService(CallService calls, RateLimiter rateLimiter, Clock clock, MeterRegistry metrics) {
        this.calls = calls; this.rateLimiter = rateLimiter; this.clock = clock; this.metrics = metrics;
    }

    public static ApiException waveDiscontinued() { return new ApiException(ErrorCode.GONE, WAVE_DISCONTINUED); }

    public StartResult start(AuthenticatedUser me, long size) {
        rateLimiter.check("transfer:start:" + me.userId(), 30, Duration.ofHours(1));
        if (!calls.livekitEnabled()) throw ApiException.invalidState("Chat transfer is not available right now.");
        if (size <= 0 || size > MAX_BYTES) throw ApiException.badRequest("Chat transfers up to 200 MB are supported.");
        Instant now = clock.instant();
        String code;
        do { code = Hashing.randomDigits(6); } while (sessions.containsKey(code));
        sessions.put(code, new Session(code, me.userId(), now, now.plus(TTL), size));
        metrics.counter("exiwave.transfer.started").increment();
        // Same account on both ends: distinct room identities so neither phone is kicked.
        return new StartResult(code, now.plus(TTL), calls.mintLiveKit(room(code), me.userId() + ":old"));
    }

    public JoinResult join(AuthenticatedUser me, String code, String clientIpHash) {
        rateLimiter.check("transfer:join:ip:" + clientIpHash, 30, Duration.ofMinutes(10)); // 6 digits — keep guessing expensive
        Session s = sessions.get(code == null ? "" : code.trim());
        // Only the account that created the code can join (another person's code looks exactly like a wrong one).
        if (s == null || s.expiresAt().isBefore(clock.instant()) || !s.ownerId().equals(me.userId()))
            throw new ApiException(ErrorCode.RESOURCE_NOT_FOUND, "That code isn't valid or has expired.");
        UUID prev = claimed.putIfAbsent(s.code(), me.userId());
        if (prev != null && !prev.equals(me.userId())) throw ApiException.invalidState("This transfer has already started.");
        metrics.counter("exiwave.transfer.joined").increment();
        return new JoinResult("chats.bin", s.size(), s.ownerId(), calls.mintLiveKit(room(s.code()), me.userId() + ":new"));
    }

    public void end(AuthenticatedUser me, String code) {
        Session s = sessions.get(code);
        if (s != null && s.ownerId().equals(me.userId())) { sessions.remove(code); claimed.remove(code); }
    }

    /** Same LiveKit room name as before, so a transfer started by an older app still meets a newer one. */
    static String room(String code) { return "wave-" + code; }

    @Scheduled(fixedDelayString = "PT60S")
    public void sweep() {
        Instant now = clock.instant();
        sessions.entrySet().removeIf(e -> e.getValue().expiresAt().isBefore(now));
        claimed.keySet().removeIf(c -> !sessions.containsKey(c));
    }
}
