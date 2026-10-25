package com.exiwave.identity;

import com.exiwave.common.audit.AuditService;
import com.exiwave.common.config.ExiWaveProperties;
import com.exiwave.common.crypto.Hashing;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import com.exiwave.common.events.DomainEvents;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.common.security.JwtService;
import com.exiwave.identity.dto.AuthDtos.*;
import com.exiwave.identity.sms.SmsProvider;
import io.micrometer.core.instrument.MeterRegistry;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Comparator;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

/**
 * Phone-number sign-in with one-time codes, device binding and rotating refresh tokens.
 *
 * Session semantics:
 * <ul>
 *   <li>Access token: short-lived JWT (user, device, session). Checked for revocation on each request.</li>
 *   <li>Refresh token: opaque, 32 bytes of entropy, stored hashed, single-use (rotation) within a family.
 *       Presenting an already-rotated token outside a short retry grace revokes the whole family.</li>
 *   <li>Device revocation, account suspension and deletion revoke every session of the device/account.</li>
 * </ul>
 */
@Service
public class AuthService {
    private static final Logger log = LoggerFactory.getLogger(AuthService.class);
    private static final String PURPOSE_SIGN_IN = "SIGN_IN";
    private static final String INVALID_CODE = "The code is incorrect or has expired.";
    private static final Duration ROTATION_RETRY_GRACE = Duration.ofSeconds(60);

    private final UserRepository users;
    private final DeviceRepository devices;
    private final AuthSessionRepository sessions;
    private final OtpChallengeRepository challenges;
    private final PhoneNumbers phones;
    private final SmsProvider sms;
    private final PasswordHasher passwords;
    private final JwtService jwt;
    private final SessionRevocationService revocation;
    private final RateLimiter rateLimiter;
    private final AuditService audit;
    private final ApplicationEventPublisher events;
    private final ExiWaveProperties props;
    private final Clock clock;
    private final MeterRegistry metrics;
    private final FirebaseTokenVerifier firebase;

    public AuthService(UserRepository users, DeviceRepository devices, AuthSessionRepository sessions,
                       OtpChallengeRepository challenges, PhoneNumbers phones, SmsProvider sms, PasswordHasher passwords,
                       JwtService jwt, SessionRevocationService revocation, RateLimiter rateLimiter, AuditService audit,
                       ApplicationEventPublisher events, ExiWaveProperties props, Clock clock, MeterRegistry metrics,
                       FirebaseTokenVerifier firebase) {
        this.firebase = firebase;
        this.users = users;
        this.devices = devices;
        this.sessions = sessions;
        this.challenges = challenges;
        this.phones = phones;
        this.sms = sms;
        this.passwords = passwords;
        this.jwt = jwt;
        this.revocation = revocation;
        this.rateLimiter = rateLimiter;
        this.audit = audit;
        this.events = events;
        this.props = props;
        this.clock = clock;
        this.metrics = metrics;
    }

    // ------------------------------------------------------------------ OTP

    @Transactional
    public OtpRequested requestOtp(OtpRequest req, String clientIpHash) {
        PhoneNumbers.Normalized phone = phones.normalize(req.phoneNumber());
        String phoneHash = phones.hash(phone.e164());
        var otp = props.auth().otp();
        rateLimiter.check("otp:req:ip:" + clientIpHash, 20, Duration.ofMinutes(10));
        rateLimiter.check("otp:req:phone:" + phoneHash, 5, Duration.ofMinutes(15));

        Instant now = clock.instant();
        Optional<OtpChallenge> last = challenges.findFirstByPhoneHashAndPurposeOrderByCreatedAtDesc(phoneHash, PURPOSE_SIGN_IN);
        if (last.isPresent() && last.get().getCreatedAt().plus(otp.resendCooldown()).isAfter(now)) {
            long wait = Duration.between(now, last.get().getCreatedAt().plus(otp.resendCooldown())).getSeconds();
            throw new ApiException(ErrorCode.TOO_MANY_ATTEMPTS, "Please wait " + Math.max(1, wait) + " seconds before requesting another code.");
        }

        // dev-code applies globally when no test-numbers are configured (local dev); when test-numbers
        // are set (prod pre-launch), only those numbers bypass real SMS. Everyone else gets an SMS.
        var testNumbers = otp.testNumbers();
        // "*" = explicit pre-launch opt-in: the fixed code works for EVERY number (CoreConfig logs loudly on prod).
        boolean numberAllowed = testNumbers == null || testNumbers.isEmpty() || testNumbers.contains("*") || testNumbers.contains(phone.e164());
        boolean devCode = otp.devCode() != null && !otp.devCode().isBlank() && numberAllowed;
        String code = devCode ? otp.devCode() : Hashing.randomDigits(otp.length());
        OtpChallenge challenge = new OtpChallenge(phoneHash, hashCode(phoneHash, code), PURPOSE_SIGN_IN, now, now.plus(otp.ttl()));
        challenges.save(challenge);

        boolean delivered = devCode || sms.sendOtp(phone.e164(), code);
        metrics.counter("exiwave.auth.otp_requested", "delivered", String.valueOf(delivered)).increment();
        if (!delivered) {
            log.warn("otp not delivered: sms provider '{}' unavailable", sms.name());
        }
        // Same shape whether or not the number is registered: no account enumeration.
        return new OtpRequested(challenge.getId().toString(), code.length(), otp.ttl().getSeconds(),
                otp.resendCooldown().getSeconds(), delivered);
    }

    @Transactional
    public AuthResponse verifyOtp(OtpVerify req, String clientIpHash) {
        PhoneNumbers.Normalized phone = phones.normalize(req.phoneNumber());
        String phoneHash = phones.hash(phone.e164());
        rateLimiter.check("otp:verify:ip:" + clientIpHash, 30, Duration.ofMinutes(10));
        rateLimiter.check("otp:verify:phone:" + phoneHash, 10, Duration.ofMinutes(15));
        Instant now = clock.instant();

        OtpChallenge challenge = challenges.findFirstByPhoneHashAndPurposeOrderByCreatedAtDesc(phoneHash, PURPOSE_SIGN_IN)
                .orElseThrow(() -> new ApiException(ErrorCode.VALIDATION_FAILED, INVALID_CODE));
        if (!challenge.isUsable(now, props.auth().otp().maxAttempts())) {
            metrics.counter("exiwave.auth.otp_failed", "reason", "unusable").increment();
            throw new ApiException(ErrorCode.VALIDATION_FAILED, INVALID_CODE);
        }
        if (!Hashing.constantTimeEquals(challenge.getCodeHash(), hashCode(phoneHash, req.code()))) {
            challenge.recordAttempt();
            challenges.save(challenge);
            metrics.counter("exiwave.auth.otp_failed", "reason", "mismatch").increment();
            audit.record(null, null, "AUTH_OTP_FAILED", "phone", null, "DENIED", null);
            throw new ApiException(ErrorCode.VALIDATION_FAILED, INVALID_CODE);
        }
        challenge.consume(now);
        challenges.save(challenge);

        return signInByPhone(phone, phoneHash, req.device(), req.deviceId(), now, "otp");
    }

    /**
     * Firebase Phone Auth sign-in: Firebase already sent and checked the SMS code on the phone; we
     * verify Google's signed ID token and treat the verified number exactly like a verified OTP.
     */
    @Transactional
    public AuthResponse verifyFirebase(FirebaseVerify req, String clientIpHash) {
        rateLimiter.check("fb:verify:ip:" + clientIpHash, 30, Duration.ofMinutes(10));
        FirebaseTokenVerifier.Verified v = firebase.verify(req.idToken());
        Instant now = clock.instant();
        // A token proves a verification that happened recently, not one replayed from an old session.
        if (v.authTime().plus(Duration.ofMinutes(10)).isBefore(now)) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "That verification is too old. Please verify your number again.");
        }
        PhoneNumbers.Normalized phone = phones.normalize(v.phoneE164());
        String phoneHash = phones.hash(phone.e164());
        rateLimiter.check("fb:verify:phone:" + phoneHash, 10, Duration.ofMinutes(15));
        return signInByPhone(phone, phoneHash, req.device(), req.deviceId(), now, "firebase");
    }

    /** Shared tail of every phone-verified sign-in (OTP or Firebase). */
    private AuthResponse signInByPhone(PhoneNumbers.Normalized phone, String phoneHash, DeviceInfo info, UUID deviceId, Instant now, String method) {
        boolean newAccount = false;
        User user = users.lockByPhoneHash(phoneHash).orElse(null);
        if (user == null) {
            user = users.save(new User(phoneHash, phone.region(), now));
            newAccount = true;
            events.publishEvent(new DomainEvents.AccountStateChanged(user.getId(), "CREATED"));
        }
        switch (user.getState()) {
            case SUSPENDED -> throw new ApiException(ErrorCode.ACCOUNT_SUSPENDED, "This account is suspended.");
            case DELETION_REQUESTED -> {
                // Signing in during the grace period cancels the deletion.
                user.setState(UserState.ACTIVE, now);
                users.save(user);
                events.publishEvent(new DomainEvents.AccountStateChanged(user.getId(), "ACTIVE"));
                audit.success(user.getId(), null, "ACCOUNT_DELETION_CANCELLED", "user", user.getId().toString());
            }
            case DELETED -> throw new IllegalStateException("deleted user still addressable by phone hash");
            default -> {}
        }

        user.setPhoneE164(phone.e164(), now); // record/backfill the plaintext number (WhatsApp-style identity)
        users.save(user);
        Device device = resolveDevice(user, info, deviceId, now);
        enforceSingleDevice(user, device, now);
        AuthResponse response = openSession(user, device, now, newAccount);
        audit.success(user.getId(), device.getId(), newAccount ? "ACCOUNT_CREATED" : "AUTH_SIGN_IN", "device", device.getId().toString());
        metrics.counter("exiwave.auth.sign_in", "new", String.valueOf(newAccount), "method", method).increment();
        return response;
    }

    /**
     * Strict single login (WhatsApp-style): an account is active on ONE phone and ONE linked device.
     * Signing in on a phone signs out every other phone; linking a web/desktop device signs out every
     * other linked device. The surviving device keeps its keys; the signed-out ones lose their sessions
     * and are revoked so senders stop encrypting to them.
     */
    void enforceSingleDevice(User user, Device keep, Instant now) {
        if (props.auth().singleDevice() == null || !props.auth().singleDevice().enabled()) return;
        boolean keepIsPhone = isPhone(keep.getPlatform());
        for (Device other : devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(user.getId())) {
            if (other.getId().equals(keep.getId())) continue;
            if (isPhone(other.getPlatform()) != keepIsPhone) continue; // the other class of device is untouched
            other.revoke(now);
            devices.save(other);
            revokeSessionsForDevice(other.getId(), "SINGLE_DEVICE");
            audit.success(user.getId(), keep.getId(), "DEVICE_REVOKED", "device", other.getId().toString());
            events.publishEvent(new DomainEvents.DeviceRevoked(user.getId(), other.getId()));
            metrics.counter("exiwave.auth.single_device_evicted", "platform", String.valueOf(other.getPlatform())).increment();
        }
    }

    static boolean isPhone(Platform p) { return p != Platform.WEB; }

    // ------------------------------------------------------------- password registration / login

    /**
     * First-time sign-up with email + password. Phone is stored (hashed) so OTP-backup login still
     * works. If an OTP-only account already exists for the phone it is upgraded with a password;
     * an account that already has a password is rejected (log in instead).
     */
    @Transactional
    public AuthResponse register(RegisterRequest req, String clientIpHash) {
        rateLimiter.check("register:ip:" + clientIpHash, 10, Duration.ofMinutes(10));
        PhoneNumbers.Normalized phone = phones.normalize(req.phoneNumber());
        String phoneHash = phones.hash(phone.e164());
        String email = req.email().trim().toLowerCase();
        Instant now = clock.instant();

        users.findByEmail(email).ifPresent(u -> {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "That email is already registered. Please log in.");
        });

        boolean newAccount;
        User user = users.lockByPhoneHash(phoneHash).orElse(null);
        if (user == null) {
            user = new User(phoneHash, phone.region(), now);
            newAccount = true;
        } else {
            if (user.hasPassword()) {
                throw new ApiException(ErrorCode.VALIDATION_FAILED, "An account already exists for this phone number. Please log in.");
            }
            if (user.getState() == UserState.SUSPENDED) throw new ApiException(ErrorCode.ACCOUNT_SUSPENDED, "This account is suspended.");
            newAccount = false;
        }
        user.register(req.firstName(), req.lastName(), email, passwords.hash(req.password()),
                req.age(), req.country(), req.stateRegion(), req.city(), req.marketingOptIn(), now);
        user.setPhoneE164(phone.e164(), now);
        user = users.save(user);
        if (newAccount) events.publishEvent(new DomainEvents.AccountStateChanged(user.getId(), "CREATED"));

        Device device = resolveDevice(user, req.device(), req.deviceId(), now);
        AuthResponse response = openSession(user, device, now, newAccount);
        audit.success(user.getId(), device.getId(), "ACCOUNT_REGISTERED", "device", device.getId().toString());
        metrics.counter("exiwave.auth.register").increment();
        return response;
    }

    /** Returning login with email (or phone) + password. Generic error to avoid account enumeration. */
    @Transactional
    public AuthResponse passwordLogin(PasswordLogin req, String clientIpHash) {
        rateLimiter.check("pwlogin:ip:" + clientIpHash, 30, Duration.ofMinutes(10));
        Instant now = clock.instant();
        String identifier = req.identifier().trim();

        User user = null;
        if (identifier.contains("@")) {
            user = users.findByEmail(identifier.toLowerCase()).orElse(null);
        } else {
            try {
                String phoneHash = phones.hash(phones.normalize(identifier).e164());
                rateLimiter.check("pwlogin:acct:" + phoneHash, 10, Duration.ofMinutes(15));
                user = users.findByPhoneHash(phoneHash).orElse(null);
            } catch (ApiException ignored) {
                // Malformed phone: fall through to generic invalid-credentials below.
            }
        }
        if (user != null) rateLimiter.check("pwlogin:acct:" + user.getId(), 10, Duration.ofMinutes(15));

        if (user == null || !passwords.matches(req.password(), user.getPasswordHash())) {
            metrics.counter("exiwave.auth.pwlogin_failed").increment();
            audit.record(user == null ? null : user.getId(), null, "AUTH_PASSWORD_FAILED", "user", null, "DENIED", null);
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "Incorrect email/phone or password.");
        }
        switch (user.getState()) {
            case SUSPENDED -> throw new ApiException(ErrorCode.ACCOUNT_SUSPENDED, "This account is suspended.");
            case DELETION_REQUESTED -> {
                user.setState(UserState.ACTIVE, now);
                users.save(user);
                events.publishEvent(new DomainEvents.AccountStateChanged(user.getId(), "ACTIVE"));
            }
            case DELETED -> throw new ApiException(ErrorCode.VALIDATION_FAILED, "Incorrect email/phone or password.");
            default -> {}
        }
        Device device = resolveDevice(user, req.device(), req.deviceId(), now);
        AuthResponse response = openSession(user, device, now, false);
        audit.success(user.getId(), device.getId(), "AUTH_PASSWORD_SIGN_IN", "device", device.getId().toString());
        metrics.counter("exiwave.auth.pwlogin").increment();
        return response;
    }

    private Device resolveDevice(User user, DeviceInfo info, UUID deviceId, Instant now) {
        if (deviceId != null) {
            Optional<Device> existing = devices.findByIdAndUserId(deviceId, user.getId()).filter(Device::isActive);
            if (existing.isPresent()) {
                Device d = existing.get();
                d.touch(now, info.appVersion());
                if (info.name() != null && !info.name().isBlank()) d.rename(info.name());
                return devices.save(d);
            }
        }
        return devices.save(new Device(user.getId(), info.name(), info.platform(), info.appVersion(), now));
    }

    private AuthResponse openSession(User user, Device device, Instant now, boolean newAccount) {
        // Bound the number of live sessions per account: evict the oldest.
        List<AuthSession> live = sessions.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(user.getId());
        int max = props.auth().maxSessionsPerUser();
        if (live.size() >= max) {
            live.stream().sorted(Comparator.comparing(AuthSession::getLastUsedAt)).limit(live.size() - max + 1).forEach(s -> {
                s.revoke(now, "SESSION_LIMIT");
                sessions.save(s);
                revocation.invalidate(s.getId());
            });
        }
        String refresh = Hashing.randomToken(32);
        AuthSession session = sessions.save(new AuthSession(user.getId(), device.getId(), UUID.randomUUID(),
                Hashing.sha256Hex(refresh), now, now.plus(props.security().refreshTokenTtl())));
        return issue(user, device, session, refresh, newAccount);
    }

    private AuthResponse issue(User user, Device device, AuthSession session, String refreshToken, boolean newAccount) {
        JwtService.IssuedToken access = jwt.issue(new AuthenticatedUser(user.getId(), device.getId(), session.getId()));
        return new AuthResponse(access.token(), access.expiresAt(), refreshToken, user.getId(), device.getId(), session.getId(), newAccount);
    }

    /**
     * Create a brand-new linked (companion) device for an already-authenticated user and open its
     * session. Used by the device-link (QR/code) flow after the primary device approves a web login.
     */
    @Transactional
    public AuthResponse openLinkedSession(UUID userId, DeviceInfo info, Instant now) {
        User user = users.findById(userId).filter(User::isActive).orElseThrow(() -> ApiException.notFound("User"));
        Device device = devices.save(new Device(user.getId(), info.name(), info.platform(), info.appVersion(), now));
        enforceSingleDevice(user, device, now); // one linked laptop/web at a time
        return openSession(user, device, now, false);
    }

    private String hashCode(String phoneHash, String code) {
        return Hashing.hmacSha256Hex(props.security().hashPepper(), phoneHash + ":" + code);
    }

    // ------------------------------------------------------------------ refresh / logout

    @Transactional
    public AuthResponse refresh(String refreshToken) {
        if (refreshToken == null || refreshToken.isBlank() || refreshToken.length() > 128) {
            throw new ApiException(ErrorCode.INVALID_TOKEN, "Your session has expired. Please sign in again.");
        }
        Instant now = clock.instant();
        AuthSession presented = sessions.findByRefreshTokenHash(Hashing.sha256Hex(refreshToken))
                .orElseThrow(() -> new ApiException(ErrorCode.INVALID_TOKEN, "Your session has expired. Please sign in again."));

        AuthSession current = presented;
        if (presented.getRevokedAt() != null) {
            if ("ROTATED".equals(presented.getRevokeReason()) && presented.getRevokedAt().plus(ROTATION_RETRY_GRACE).isAfter(now)) {
                // Likely a client retry after a lost response: continue from the replacement if it is unused.
                Optional<AuthSession> replacement = Optional.ofNullable(presented.getReplacedBy()).flatMap(sessions::findById)
                        .filter(r -> r.isActive(now) && r.getLastUsedAt().equals(r.getCreatedAt()));
                if (replacement.isEmpty()) return reuseDetected(presented, now);
                current = replacement.get();
            } else if ("ROTATED".equals(presented.getRevokeReason())) {
                return reuseDetected(presented, now);
            } else {
                throw new ApiException(ErrorCode.SESSION_REVOKED, "Your session is no longer valid. Please sign in again.");
            }
        }
        if (!current.isActive(now)) {
            throw new ApiException(ErrorCode.SESSION_EXPIRED, "Your session has expired. Please sign in again.");
        }
        User user = users.findById(current.getUserId()).orElseThrow(() -> new ApiException(ErrorCode.SESSION_REVOKED, "Your session is no longer valid."));
        Device device = devices.findById(current.getDeviceId()).orElseThrow(() -> new ApiException(ErrorCode.SESSION_REVOKED, "Your session is no longer valid."));
        if (!user.isActive() || !device.isActive()) {
            current.revoke(now, user.isActive() ? "DEVICE_REVOKED" : "ACCOUNT_STATE");
            sessions.save(current);
            revocation.invalidate(current.getId());
            throw new ApiException(user.getState() == UserState.SUSPENDED ? ErrorCode.ACCOUNT_SUSPENDED : ErrorCode.SESSION_REVOKED,
                    "Your session is no longer valid. Please sign in again.");
        }

        String newRefresh = Hashing.randomToken(32);
        AuthSession next = sessions.save(new AuthSession(user.getId(), device.getId(), current.getFamilyId(),
                Hashing.sha256Hex(newRefresh), now, now.plus(props.security().refreshTokenTtl())));
        current.rotateTo(next.getId(), now);
        sessions.save(current);
        revocation.invalidate(current.getId());
        device.touch(now, null);
        devices.save(device);
        metrics.counter("exiwave.auth.refresh").increment();
        return issue(user, device, next, newRefresh, false);
    }

    private AuthResponse reuseDetected(AuthSession presented, Instant now) {
        List<AuthSession> family = sessions.findByUserIdAndFamilyIdAndRevokedAtIsNull(presented.getUserId(), presented.getFamilyId());
        for (AuthSession s : family) {
            s.revoke(now, "REUSE_DETECTED");
            sessions.save(s);
            revocation.invalidate(s.getId());
        }
        metrics.counter("exiwave.auth.refresh_reuse_detected").increment();
        audit.record(presented.getUserId(), presented.getDeviceId(), "AUTH_REFRESH_REUSE", "session", presented.getId().toString(), "DENIED", null);
        throw new ApiException(ErrorCode.SESSION_REVOKED, "Your session is no longer valid. Please sign in again.");
    }

    @Transactional
    public void logout(String refreshToken, AuthenticatedUser maybeUser) {
        Instant now = clock.instant();
        if (refreshToken != null && !refreshToken.isBlank() && refreshToken.length() <= 128) {
            sessions.findByRefreshTokenHash(Hashing.sha256Hex(refreshToken)).ifPresent(s -> {
                s.revoke(now, "LOGOUT");
                sessions.save(s);
                revocation.invalidate(s.getId());
                audit.success(s.getUserId(), s.getDeviceId(), "AUTH_LOGOUT", "session", s.getId().toString());
            });
        } else if (maybeUser != null) {
            sessions.findById(maybeUser.sessionId()).ifPresent(s -> {
                s.revoke(now, "LOGOUT");
                sessions.save(s);
                revocation.invalidate(s.getId());
            });
        }
    }

    // ------------------------------------------------------------------ session management

    @Transactional(readOnly = true)
    public SessionList listSessions(AuthenticatedUser me) {
        List<AuthSession> live = sessions.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(me.userId());
        List<Device> devs = devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(me.userId());
        return new SessionList(live.stream().map(s -> {
            Device d = devs.stream().filter(x -> x.getId().equals(s.getDeviceId())).findFirst().orElse(null);
            return new SessionView(s.getId(), s.getDeviceId(), d == null ? "" : d.getName(), d == null ? null : d.getPlatform(),
                    s.getCreatedAt(), s.getLastUsedAt(), s.getExpiresAt(), s.getId().equals(me.sessionId()));
        }).toList());
    }

    @Transactional
    public void revokeSession(AuthenticatedUser me, UUID sessionId) {
        AuthSession s = sessions.findByIdAndUserId(sessionId, me.userId()).orElseThrow(() -> ApiException.notFound("Session"));
        s.revoke(clock.instant(), "USER_REVOKED");
        sessions.save(s);
        revocation.invalidate(s.getId());
        audit.success(me.userId(), me.deviceId(), "SESSION_REVOKED", "session", sessionId.toString());
    }

    /** Used by device revocation, suspension and deletion. */
    @Transactional
    public void revokeAllSessions(UUID userId, String reason, UUID exceptSessionId) {
        Instant now = clock.instant();
        for (AuthSession s : sessions.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(userId)) {
            if (exceptSessionId != null && s.getId().equals(exceptSessionId)) continue;
            s.revoke(now, reason);
            sessions.save(s);
            revocation.invalidate(s.getId());
        }
    }

    @Transactional
    public void revokeSessionsForDevice(UUID deviceId, String reason) {
        Instant now = clock.instant();
        for (AuthSession s : sessions.findByDeviceIdAndRevokedAtIsNull(deviceId)) {
            s.revoke(now, reason);
            sessions.save(s);
            revocation.invalidate(s.getId());
        }
    }
}
