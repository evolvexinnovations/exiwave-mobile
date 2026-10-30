package com.exiwave.wave;

import com.exiwave.calls.CallService;
import com.exiwave.calls.dto.CallDtos.LiveKitAccess;
import com.exiwave.common.crypto.Hashing;
import com.exiwave.common.error.ApiException;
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
 * "Wave" — send a file to a person next to you without a chat: the sender gets a 6-digit code, the
 * receiver types (or scans) it, and the bytes flow phone↔phone through a short-lived LiveKit data
 * room (encrypted in transit, never stored on any server). Works anywhere, not only on the same
 * Wi-Fi. Sessions live 10 minutes and allow exactly one receiver.
 */
@Service
public class WaveService {
    /** {@code transfer}: chat transfer between two phones of the SAME account (WhatsApp "Transfer chats"). */
    public record WaveSession(String code, UUID ownerId, Instant createdAt, Instant expiresAt, String fileName, long size, boolean transfer) {}
    public record StartResult(String code, Instant expiresAt, LiveKitAccess livekit) {}
    public record JoinResult(String fileName, long size, UUID senderId, LiveKitAccess livekit) {}

    private static final Duration TTL = Duration.ofMinutes(10);
    /** Chat transfer: time to sign in on the new phone and scan the code. */
    private static final Duration TRANSFER_TTL = Duration.ofMinutes(30);
    private final Map<String, WaveSession> sessions = new ConcurrentHashMap<>();
    private final Map<String, UUID> claimed = new ConcurrentHashMap<>();
    private final CallService calls;
    private final RateLimiter rateLimiter;
    private final Clock clock;
    private final MeterRegistry metrics;

    public WaveService(CallService calls, RateLimiter rateLimiter, Clock clock, MeterRegistry metrics) {
        this.calls = calls; this.rateLimiter = rateLimiter; this.clock = clock; this.metrics = metrics;
    }

    public StartResult start(AuthenticatedUser me, String fileName, long size) { return start(me, fileName, size, false); }

    public StartResult start(AuthenticatedUser me, String fileName, long size, boolean transfer) {
        rateLimiter.check("wave:start:" + me.userId(), 30, Duration.ofHours(1));
        if (!calls.livekitEnabled()) throw ApiException.invalidState("Wave is not available right now.");
        if (size <= 0 || size > 200L * 1024 * 1024) throw ApiException.badRequest("Files up to 200 MB can be waved.");
        Instant now = clock.instant();
        String code;
        do { code = Hashing.randomDigits(6); } while (sessions.containsKey(code));
        sessions.put(code, new WaveSession(code, me.userId(), now, now.plus(transfer ? TRANSFER_TTL : TTL), fileName == null ? "file" : fileName, size, transfer));
        metrics.counter("exiwave.wave.started").increment();
        // Same account on both ends for a transfer: distinct room identities so neither phone is kicked.
        return new StartResult(code, now.plus(transfer ? TRANSFER_TTL : TTL), calls.mintLiveKit("wave-" + code, me.userId() + (transfer ? ":old" : "")));
    }

    public JoinResult join(AuthenticatedUser me, String code, String clientIpHash) {
        rateLimiter.check("wave:join:ip:" + clientIpHash, 30, Duration.ofMinutes(10)); // 6 digits — keep guessing expensive
        WaveSession s = sessions.get(code == null ? "" : code.trim());
        if (s == null || s.expiresAt().isBefore(clock.instant())) throw ApiException.notFound("That code isn't valid or has expired.");
        if (s.transfer() && !s.ownerId().equals(me.userId())) throw ApiException.notFound("That code isn't valid or has expired.");
        if (!s.transfer() && s.ownerId().equals(me.userId())) throw ApiException.badRequest("That's your own code.");
        UUID prev = claimed.putIfAbsent(code, me.userId());
        if (prev != null && !prev.equals(me.userId())) throw ApiException.invalidState("Someone has already received this file.");
        metrics.counter("exiwave.wave.joined").increment();
        return new JoinResult(s.fileName(), s.size(), s.ownerId(), calls.mintLiveKit("wave-" + code, me.userId() + (s.transfer() ? ":new" : "")));
    }

    public void end(AuthenticatedUser me, String code) {
        WaveSession s = sessions.get(code);
        if (s != null && s.ownerId().equals(me.userId())) { sessions.remove(code); claimed.remove(code); }
    }

    @Scheduled(fixedDelayString = "PT60S")
    public void sweep() {
        Instant now = clock.instant();
        sessions.entrySet().removeIf(e -> e.getValue().expiresAt().isBefore(now));
        claimed.keySet().removeIf(c -> !sessions.containsKey(c));
    }
}
