package com.exiwave.identity;

import com.exiwave.common.crypto.Hashing;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.identity.dto.AuthDtos.AuthResponse;
import com.exiwave.identity.dto.AuthDtos.DeviceInfo;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.UUID;

/**
 * WhatsApp-Web-style device linking. A web client calls {@link #start} and shows the returned QR
 * (and short code). The authenticated primary device scans/enters it and calls {@link #approve},
 * which mints a new linked session. The web client polls {@link #claim} with its secret to collect
 * that session exactly once. Links are single-use and expire in two minutes.
 */
@Service
public class DeviceLinkService {
    private static final Duration TTL = Duration.ofMinutes(2);
    private static final char[] ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789".toCharArray(); // no I/O/0/1

    private final DeviceLinkRepository links;
    private final AuthService auth;
    private final RateLimiter rateLimiter;
    private final Clock clock;
    private final SecureRandom rng = new SecureRandom();

    public DeviceLinkService(DeviceLinkRepository links, AuthService auth, RateLimiter rateLimiter, Clock clock) {
        this.links = links;
        this.auth = auth;
        this.rateLimiter = rateLimiter;
        this.clock = clock;
    }

    public record StartResult(UUID linkId, String code, String qrPayload, String claimToken, Instant expiresAt) {}
    public record ApproveRequest(UUID linkId, String nonce, @jakarta.validation.constraints.Size(max = 16) String code) {}
    /** {@code deviceId}: the new linked device, so the phone can hand it the chat history (end-to-end encrypted). */
    public record ApprovedView(String status, String deviceName, UUID deviceId) {}
    public record ClaimRequest(@NotNull UUID linkId, @NotBlank @jakarta.validation.constraints.Size(max = 64) String claimToken) {}
    public record ClaimResult(String status, AuthResponse session) {}

    @Transactional
    public StartResult start(String clientIpHash) { return start(clientIpHash, null); }

    /** {@code userAgent}: the web browser's User-Agent (cut to 512), kept only to name the device on approval. */
    @Transactional
    public StartResult start(String clientIpHash, String userAgent) {
        rateLimiter.check("link:start:" + clientIpHash, 30, Duration.ofHours(1));
        Instant now = clock.instant();
        String nonce = Hashing.randomToken(18);
        String claimToken = Hashing.randomToken(24);
        String code = newCode();
        DeviceLink link = links.save(new DeviceLink(code, Hashing.sha256Hex(nonce), Hashing.sha256Hex(claimToken), now, now.plus(TTL), userAgent));
        String qrPayload = "exiwave-link:" + link.getId() + ":" + nonce;
        return new StartResult(link.getId(), code, qrPayload, claimToken, link.getExpiresAt());
    }

    /** Called by the authenticated primary device after scanning the QR or entering the code. */
    @Transactional
    public ApprovedView approve(AuthenticatedUser me, ApproveRequest req) {
        rateLimiter.check("link:approve:" + me.userId(), 30, Duration.ofHours(1));
        Instant now = clock.instant();
        DeviceLink link = (req.linkId() != null
                ? links.findById(req.linkId())
                : (req.code() != null ? links.findByCode(req.code().trim().toUpperCase()) : java.util.Optional.<DeviceLink>empty()))
                .orElseThrow(() -> ApiException.notFound("Link"));

        if (link.isExpired(now)) { link.expire(); links.save(link); throw ApiException.invalidState("This link has expired. Refresh the web page and try again."); }
        if (link.getStatus() != DeviceLink.Status.PENDING) throw ApiException.invalidState("This link has already been used.");
        // QR path proves possession of the nonce; typed-code path is gated by the matched code + auth.
        if (req.nonce() != null && !Hashing.sha256Hex(req.nonce()).equals(link.getPairingNonceHash())) {
            throw ApiException.badRequest("This QR code is not valid.");
        }

        String name = webDeviceName(link.getUserAgent());
        AuthResponse session = auth.openLinkedSession(me.userId(), new DeviceInfo(name, Platform.WEB, null), now);
        link.approve(session.userId(), session.deviceId(), session.sessionId(), session.refreshToken(), session.token(), session.accessTokenExpiresAt(), now);
        links.save(link);
        return new ApprovedView("APPROVED", name, session.deviceId());
    }

    static final String FALLBACK_WEB_NAME = "Web browser";

    /** "Chrome on Windows" from the starting browser, or "Web browser" when it can't be told. */
    static String webDeviceName(String userAgent) {
        String n = DeviceNames.fromUserAgent(userAgent);
        return n == null || n.isBlank() ? FALLBACK_WEB_NAME : n;
    }

    /** Polled by the web client; returns the session exactly once after approval. */
    @Transactional
    public ClaimResult claim(ClaimRequest req) {
        rateLimiter.check("link:claim:" + req.linkId(), 120, Duration.ofHours(1));
        Instant now = clock.instant();
        DeviceLink link = links.findById(req.linkId()).orElseThrow(() -> ApiException.notFound("Link"));
        if (!Hashing.sha256Hex(req.claimToken()).equals(link.getClaimTokenHash())) throw ApiException.notFound("Link");
        if (link.getStatus() == DeviceLink.Status.PENDING) {
            if (link.isExpired(now)) { link.expire(); links.save(link); throw ApiException.invalidState("This link has expired."); }
            return new ClaimResult("PENDING", null);
        }
        if (link.getStatus() != DeviceLink.Status.APPROVED) throw ApiException.invalidState("This link is no longer valid.");

        AuthResponse session = new AuthResponse(link.getIssuedAccessToken(), link.getAccessExpiresAt(), link.getIssuedRefreshToken(),
                link.getApprovedUserId(), link.getApprovedDeviceId(), link.getSessionId(), false);
        link.markClaimed();
        links.save(link);
        return new ClaimResult("APPROVED", session);
    }

    private String newCode() {
        StringBuilder b = new StringBuilder(8);
        for (int i = 0; i < 8; i++) b.append(ALPHABET[rng.nextInt(ALPHABET.length)]);
        return b.toString();
    }
}
