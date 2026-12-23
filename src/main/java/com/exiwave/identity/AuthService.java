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
    private TwoStepChallengeRepository twoStep;
    private static final Duration TWO_STEP_TTL = Duration.ofMinutes(10);
    private static final Duration TWO_STEP_RESET_WAIT = Duration.ofDays(7);

    @org.springframework.beans.factory.annotation.Autowired
    void setTwoStepRepository(TwoStepChallengeRepository twoStep) { this.twoStep = twoStep; }

    private SignInCountryPolicy countryPolicy;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void setCountryPolicy(SignInCountryPolicy countryPolicy) { this.countryPolicy = countryPolicy; }

    static final String COUNTRY_MESSAGE = "ExiWave isn't available in your country yet.";

    private void requireCountry(String region, boolean existingAccount) {
        if (countryPolicy == null) return;
        boolean ok = existingAccount ? countryPolicy.allowsExistingAccount(region) : countryPolicy.allowsNewAccount(region);
        if (!ok) {
            metrics.counter("exiwave.auth.country_refused", "existing", String.valueOf(existingAccount)).increment();
            audit.record(null, null, "AUTH_COUNTRY_REFUSED", "region", region, "DENIED", existingAccount ? "existing" : "new");
            throw new ApiException(ErrorCode.COUNTRY_NOT_AVAILABLE, COUNTRY_MESSAGE);
        }
    }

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
        // Country rule before any SMS is sent (and paid for). Only numbers from a refused country learn anything here.
        if (countryPolicy != null) {
            boolean existing = users.findByPhoneHash(phoneHash).filter(u -> u.getState() != UserState.DELETED).isPresent();
            requireCountry(phone.region(), existing);
        }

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
            requireCountry(phone.region(), false);
            user = users.save(new User(phoneHash, phone.region(), now));
            newAccount = true;
            events.publishEvent(new DomainEvents.AccountStateChanged(user.getId(), "CREATED"));
        }
        if (user.getState() == UserState.DELETED) throw new IllegalStateException("deleted user still addressable by phone hash");
        admitSignIn(user, now);

        user.setPhoneE164(phone.e164(), now); // record/backfill the plaintext number (WhatsApp-style identity)
        users.save(user);
        return finishSignIn(user, newAccount, info, deviceId, now, method);
    }

    /**
     * Sign-in by an already-verified credential other than the phone number (passkeys). Ends exactly like
     * an OTP sign-in: the same account-state rules, two-step PIN on a new phone, single-device rule and session.
     */
    @Transactional
    public AuthResponse signInVerifiedUser(UUID userId, DeviceInfo info, UUID deviceId, String method) {
        Instant now = clock.instant();
        User user = users.findById(userId).filter(u -> u.getState() != UserState.DELETED)
                .orElseThrow(() -> new ApiException(ErrorCode.VALIDATION_FAILED, "That passkey isn't recognised."));
        admitSignIn(user, now);
        return finishSignIn(user, false, info, deviceId, now, method);
    }

    /** Account-state gate shared by every sign-in path: suspended accounts stay out; signing in cancels a pending deletion. */
    private void admitSignIn(User user, Instant now) {
        requireCountry(user.getPhoneRegion(), true);
        switch (user.getState()) {
            case SUSPENDED -> throw new ApiException(ErrorCode.ACCOUNT_SUSPENDED, "This account is suspended.");
            case DELETION_REQUESTED -> {
                // Signing in during the grace period cancels the deletion.
                user.setState(UserState.ACTIVE, now);
                users.save(user);
                events.publishEvent(new DomainEvents.AccountStateChanged(user.getId(), "ACTIVE"));
                audit.success(user.getId(), null, "ACCOUNT_DELETION_CANCELLED", "user", user.getId().toString());
            }
            default -> {}
        }
    }

    /** Shared tail: two-step PIN on a new phone, else device + single-device rule + session. */
    private AuthResponse finishSignIn(User user, boolean newAccount, DeviceInfo info, UUID deviceId, Instant now, String method) {
        // Two-step verification: a new phone needs the account's PIN too (the same, still-signed-in
        // phone re-verifying its number does not). After a "forgot PIN" wait has passed, the PIN is dropped.
        if (!newAccount && user.hasTwoStepPin() && twoStep != null && !isActiveDeviceOf(user, deviceId)) {
            if (user.twoStepResetDue(now)) {
                user.setTwoStepPin(null, now);
                users.save(user);
                audit.success(user.getId(), null, "TWO_STEP_RESET", "user", user.getId().toString());
            } else {
                TwoStepChallenge ch = twoStep.save(new TwoStepChallenge(user.getId(), info.name(), info.platform(), info.appVersion(), deviceId, now, now.plus(TWO_STEP_TTL)));
                audit.record(user.getId(), null, "TWO_STEP_REQUIRED", "user", user.getId().toString(), "PENDING", null);
                return new AuthResponse(null, null, null, null, null, null, false, new TwoStepRequired(ch.getId(), ch.getExpiresAt(), user.getTwoStepResetAt()));
            }
        }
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
            // 18 Dec (owner: after reinstalling, messages sent meanwhile were missing): what was still waiting for the old
            // phone moves to the new one instead of being dropped.
            events.publishEvent(new DomainEvents.DeviceReplaced(user.getId(), other.getId(), keep.getId()));
            events.publishEvent(new DomainEvents.DeviceRevoked(user.getId(), other.getId()));
            metrics.counter("exiwave.auth.single_device_evicted", "platform", String.valueOf(other.getPlatform())).increment();
        }
    }

    static boolean isPhone(Platform p) { return p != Platform.WEB; }

    private boolean isActiveDeviceOf(User user, UUID deviceId) {
        return deviceId != null && devices.findByIdAndUserId(deviceId, user.getId()).filter(Device::isActive).isPresent();
    }

    // ------------------------------------------------------------- two-step verification

    /** Finish a sign-in with the account's PIN. Wrong PINs count against the challenge (5) and the account. */
    @Transactional(noRollbackFor = ApiException.class)
    public AuthResponse verifyTwoStep(TwoStepVerify req, String clientIpHash) {
        rateLimiter.check("2sv:ip:" + clientIpHash, 30, Duration.ofMinutes(10));
        Instant now = clock.instant();
        TwoStepChallenge ch = twoStep.findById(req.challengeId()).orElseThrow(() -> new ApiException(ErrorCode.VALIDATION_FAILED, "Please verify your number again."));
        rateLimiter.check("2sv:acct:" + ch.getUserId(), 10, Duration.ofHours(1));
        if (!ch.isUsable(now)) throw new ApiException(ErrorCode.VALIDATION_FAILED, "Please verify your number again.");
        User user = users.findById(ch.getUserId()).orElseThrow(() -> new ApiException(ErrorCode.VALIDATION_FAILED, "Please verify your number again."));
        if (user.getState() == UserState.SUSPENDED) throw new ApiException(ErrorCode.ACCOUNT_SUSPENDED, "This account is suspended.");
        if (user.hasTwoStepPin() && !passwords.matches(req.pin(), user.getTwoStepPinHash())) {
            ch.recordAttempt();
            twoStep.save(ch);
            audit.record(user.getId(), null, "TWO_STEP_FAILED", "user", user.getId().toString(), "DENIED", null);
            metrics.counter("exiwave.auth.two_step_failed").increment();
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "Incorrect PIN.");
        }
        ch.consume(now);
        twoStep.save(ch);
        Device device = resolveDevice(user, new DeviceInfo(ch.getDeviceName(), ch.getPlatform(), ch.getAppVersion()), ch.getDeviceId(), now);
        enforceSingleDevice(user, device, now);
        AuthResponse response = openSession(user, device, now, false);
        audit.success(user.getId(), device.getId(), "AUTH_SIGN_IN", "device", device.getId().toString());
        metrics.counter("exiwave.auth.sign_in", "new", "false", "method", "two-step").increment();
        return response;
    }

    /** "Forgot PIN": you can sign in without it after 7 days (WhatsApp). Returns when. */
    @Transactional
    public TwoStepForgotResult forgotTwoStep(TwoStepForgot req) {
        Instant now = clock.instant();
        TwoStepChallenge ch = twoStep.findById(req.challengeId()).filter(c -> c.isUsable(now))
                .orElseThrow(() -> new ApiException(ErrorCode.VALIDATION_FAILED, "Please verify your number again."));
        User user = users.findById(ch.getUserId()).orElseThrow();
        user.requestTwoStepReset(now.plus(TWO_STEP_RESET_WAIT));
        users.save(user);
        audit.success(user.getId(), null, "TWO_STEP_RESET_REQUESTED", "user", user.getId().toString());
        return new TwoStepForgotResult(user.getTwoStepResetAt());
    }

    @Transactional
    public void setTwoStepPin(AuthenticatedUser me, TwoStepSet req) {
        rateLimiter.check("2sv:set:" + me.userId(), 20, Duration.ofHours(1));
        User user = users.findById(me.userId()).orElseThrow(() -> ApiException.notFound("User"));
        user.setTwoStepPin(passwords.hash(req.pin()), clock.instant());
        users.save(user);
        audit.success(me.userId(), me.deviceId(), "TWO_STEP_SET", "user", me.userId().toString());
    }

    /** 21 Dec (tester row 21): off only with the current PIN (wrong PINs count toward a limit). */
    @Transactional
    public void disableTwoStep(AuthenticatedUser me, TwoStepOff req) {
        rateLimiter.check("2sv:off:" + me.userId(), 10, Duration.ofHours(1));
        User user = users.findById(me.userId()).orElseThrow(() -> ApiException.notFound("User"));
        if (!user.hasTwoStepPin()) return; // already off
        if (!passwords.matches(req.pin(), user.getTwoStepPinHash())) {
            audit.record(me.userId(), me.deviceId(), "TWO_STEP_DISABLE_DENIED", "user", me.userId().toString(), "DENIED", null);
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "That PIN isn't right.");
        }
        user.setTwoStepPin(null, clock.instant());
        users.save(user);
        audit.success(me.userId(), me.deviceId(), "TWO_STEP_DISABLED", "user", me.userId().toString());
    }

    static final String PURPOSE_TWO_STEP_RESET = "TWO_STEP_RESET";

    /** "+919876543210" -> "+91•••••3210": enough to recognise your number, not to read it off a shoulder. */
    static String maskNumber(String e164) {
        if (e164 == null || e164.length() < 7) return "••••";
        return e164.substring(0, 3) + "•".repeat(e164.length() - 7) + e164.substring(e164.length() - 4);
    }

    /**
     * 21 Dec (tester row 22): Forgot PIN while signed in. A code is texted to the account's registered number
     * (the same SMS as sign-in). The code is bound to this account.
     */
    @Transactional
    public TwoStepRecoverSent requestTwoStepRecovery(AuthenticatedUser me, String clientIpHash) {
        User user = users.findById(me.userId()).orElseThrow(() -> ApiException.notFound("User"));
        if (!user.hasTwoStepPin()) throw ApiException.badRequest("Two-step verification is already off.");
        String e164 = user.getPhoneE164();
        if (e164 == null || e164.isBlank()) throw ApiException.badRequest("There's no phone number on this account to send a code to.");
        var otp = props.auth().otp();
        rateLimiter.check("2sv:rec:req:" + me.userId(), 5, Duration.ofHours(1));
        rateLimiter.check("otp:req:ip:" + clientIpHash, 20, Duration.ofMinutes(10));
        String phoneHash = user.getPhoneHash();
        Instant now = clock.instant();
        Optional<OtpChallenge> last = challenges.findFirstByPhoneHashAndPurposeOrderByCreatedAtDesc(phoneHash, PURPOSE_TWO_STEP_RESET);
        if (last.isPresent() && last.get().getCreatedAt().plus(otp.resendCooldown()).isAfter(now)) {
            long wait = Duration.between(now, last.get().getCreatedAt().plus(otp.resendCooldown())).getSeconds();
            throw new ApiException(ErrorCode.TOO_MANY_ATTEMPTS, "Please wait " + Math.max(1, wait) + " seconds before requesting another code.");
        }
        var testNumbers = otp.testNumbers();
        boolean numberAllowed = testNumbers == null || testNumbers.isEmpty() || testNumbers.contains("*") || testNumbers.contains(e164);
        boolean devCode = otp.devCode() != null && !otp.devCode().isBlank() && numberAllowed;
        String code = devCode ? otp.devCode() : Hashing.randomDigits(otp.length());
        challenges.save(new OtpChallenge(phoneHash, hashCode(phoneHash, me.userId() + ":2sv:" + code), PURPOSE_TWO_STEP_RESET, now, now.plus(otp.ttl())));
        boolean delivered = devCode || sms.sendOtp(e164, code);
        audit.success(me.userId(), me.deviceId(), "TWO_STEP_RECOVERY_REQUESTED", "user", me.userId().toString());
        return new TwoStepRecoverSent(maskNumber(e164), code.length(), otp.ttl().getSeconds(), otp.resendCooldown().getSeconds(), delivered);
    }

    /** With the texted code: set a new PIN ({@code newPin}) or turn two-step verification off. */
    @Transactional
    public void recoverTwoStep(AuthenticatedUser me, TwoStepRecover req) {
        rateLimiter.check("2sv:rec:verify:" + me.userId(), 10, Duration.ofMinutes(15));
        User user = users.findById(me.userId()).orElseThrow(() -> ApiException.notFound("User"));
        Instant now = clock.instant();
        OtpChallenge challenge = challenges.findFirstByPhoneHashAndPurposeOrderByCreatedAtDesc(user.getPhoneHash(), PURPOSE_TWO_STEP_RESET)
                .orElseThrow(() -> new ApiException(ErrorCode.VALIDATION_FAILED, INVALID_CODE));
        if (!challenge.isUsable(now, props.auth().otp().maxAttempts())) throw new ApiException(ErrorCode.VALIDATION_FAILED, INVALID_CODE);
        if (!Hashing.constantTimeEquals(challenge.getCodeHash(), hashCode(user.getPhoneHash(), me.userId() + ":2sv:" + req.code().trim()))) {
            challenge.recordAttempt();
            challenges.save(challenge);
            throw new ApiException(ErrorCode.VALIDATION_FAILED, INVALID_CODE);
        }
        challenge.consume(now);
        challenges.save(challenge);
        boolean reset = req.newPin() != null && !req.newPin().isBlank();
        user.setTwoStepPin(reset ? passwords.hash(req.newPin()) : null, now);
        users.save(user);
        audit.success(me.userId(), me.deviceId(), reset ? "TWO_STEP_RESET_BY_SMS" : "TWO_STEP_DISABLED_BY_SMS", "user", me.userId().toString());
    }

    /** The app's periodic "enter your PIN" reminder (helps people remember it). */
    @Transactional(readOnly = true)
    public boolean checkTwoStepPin(AuthenticatedUser me, TwoStepCheck req) {
        rateLimiter.check("2sv:check:" + me.userId(), 20, Duration.ofHours(1));
        User user = users.findById(me.userId()).orElseThrow(() -> ApiException.notFound("User"));
        return user.hasTwoStepPin() && passwords.matches(req.pin(), user.getTwoStepPinHash());
    }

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
            requireCountry(phone.region(), false);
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
        requireCountry(user.getPhoneRegion(), true);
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
                revocation.invalidate(s);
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

    private static final String PURPOSE_CHANGE_NUMBER = "CHANGE_NUMBER";

    /**
     * Change number (WhatsApp): a code goes to the NEW number; once it's verified the account
     * (chats, groups, contacts' view of you) moves there. The code is bound to this account, so a
     * code requested by someone else for the same number can't be used.
     */
    @Transactional
    public java.util.Map<String, Object> requestChangeNumber(AuthenticatedUser me, String newNumber, String clientIpHash) {
        if (newNumber == null || newNumber.isBlank()) throw ApiException.badRequest("Enter your new phone number.");
        PhoneNumbers.Normalized phone = phones.normalize(newNumber);
        String phoneHash = phones.hash(phone.e164());
        User user = users.findById(me.userId()).orElseThrow(() -> ApiException.notFound("User"));
        if (phoneHash.equals(user.getPhoneHash())) throw ApiException.badRequest("That's already your number.");
        if (users.findByPhoneHash(phoneHash).filter(u -> u.getState() != UserState.DELETED).isPresent())
            throw ApiException.conflict("That number already has an ExiWave account. Delete that account first.");
        var otp = props.auth().otp();
        rateLimiter.check("chnum:req:user:" + me.userId(), 5, Duration.ofDays(1));
        rateLimiter.check("otp:req:ip:" + clientIpHash, 20, Duration.ofMinutes(10));
        Instant now = clock.instant();
        Optional<OtpChallenge> last = challenges.findFirstByPhoneHashAndPurposeOrderByCreatedAtDesc(phoneHash, PURPOSE_CHANGE_NUMBER);
        if (last.isPresent() && last.get().getCreatedAt().plus(otp.resendCooldown()).isAfter(now)) {
            long wait = Duration.between(now, last.get().getCreatedAt().plus(otp.resendCooldown())).getSeconds();
            throw new ApiException(ErrorCode.TOO_MANY_ATTEMPTS, "Please wait " + Math.max(1, wait) + " seconds before requesting another code.");
        }
        var testNumbers = otp.testNumbers();
        boolean numberAllowed = testNumbers == null || testNumbers.isEmpty() || testNumbers.contains("*") || testNumbers.contains(phone.e164());
        boolean devCode = otp.devCode() != null && !otp.devCode().isBlank() && numberAllowed;
        String code = devCode ? otp.devCode() : Hashing.randomDigits(otp.length());
        challenges.save(new OtpChallenge(phoneHash, hashCode(phoneHash, me.userId() + ":" + code), PURPOSE_CHANGE_NUMBER, now, now.plus(otp.ttl())));
        boolean delivered = devCode || sms.sendOtp(phone.e164(), code);
        return java.util.Map.of("codeLength", code.length(), "expiresInSeconds", otp.ttl().getSeconds(),
                "resendAfterSeconds", otp.resendCooldown().getSeconds(), "delivered", delivered);
    }

    @Transactional
    public String verifyChangeNumber(AuthenticatedUser me, String newNumber, String code) {
        if (newNumber == null || code == null) throw new ApiException(ErrorCode.VALIDATION_FAILED, INVALID_CODE);
        PhoneNumbers.Normalized phone = phones.normalize(newNumber);
        String phoneHash = phones.hash(phone.e164());
        rateLimiter.check("chnum:verify:user:" + me.userId(), 10, Duration.ofMinutes(15));
        Instant now = clock.instant();
        OtpChallenge challenge = challenges.findFirstByPhoneHashAndPurposeOrderByCreatedAtDesc(phoneHash, PURPOSE_CHANGE_NUMBER)
                .orElseThrow(() -> new ApiException(ErrorCode.VALIDATION_FAILED, INVALID_CODE));
        if (!challenge.isUsable(now, props.auth().otp().maxAttempts())) throw new ApiException(ErrorCode.VALIDATION_FAILED, INVALID_CODE);
        if (!Hashing.constantTimeEquals(challenge.getCodeHash(), hashCode(phoneHash, me.userId() + ":" + code.trim()))) {
            challenge.recordAttempt();
            challenges.save(challenge);
            throw new ApiException(ErrorCode.VALIDATION_FAILED, INVALID_CODE);
        }
        challenge.consume(now);
        challenges.save(challenge);
        if (users.findByPhoneHash(phoneHash).filter(u -> u.getState() != UserState.DELETED).isPresent())
            throw ApiException.conflict("That number already has an ExiWave account.");
        User user = users.findById(me.userId()).orElseThrow(() -> ApiException.notFound("User"));
        user.changePhone(phoneHash, phone.region(), phone.e164(), now);
        users.save(user);
        audit.success(me.userId(), me.deviceId(), "PHONE_CHANGED", "user", me.userId().toString());
        return phone.e164();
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
            revocation.invalidate(current);
            throw new ApiException(user.getState() == UserState.SUSPENDED ? ErrorCode.ACCOUNT_SUSPENDED : ErrorCode.SESSION_REVOKED,
                    "Your session is no longer valid. Please sign in again.");
        }

        String newRefresh = Hashing.randomToken(32);
        AuthSession next = sessions.save(new AuthSession(user.getId(), device.getId(), current.getFamilyId(),
                Hashing.sha256Hex(newRefresh), now, now.plus(props.security().refreshTokenTtl())));
        current.rotateTo(next.getId(), now);
        sessions.save(current);
        revocation.invalidate(current);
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
            revocation.invalidate(s);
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
                revocation.invalidate(s);
                audit.success(s.getUserId(), s.getDeviceId(), "AUTH_LOGOUT", "session", s.getId().toString());
            });
        } else if (maybeUser != null) {
            sessions.findById(maybeUser.sessionId()).ifPresent(s -> {
                s.revoke(now, "LOGOUT");
                sessions.save(s);
                revocation.invalidate(s);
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
        revocation.invalidate(s);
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
            revocation.invalidate(s);
        }
    }

    @Transactional
    public void revokeSessionsForDevice(UUID deviceId, String reason) {
        Instant now = clock.instant();
        for (AuthSession s : sessions.findByDeviceIdAndRevokedAtIsNull(deviceId)) {
            s.revoke(now, reason);
            sessions.save(s);
            revocation.invalidate(s);
        }
    }
}
