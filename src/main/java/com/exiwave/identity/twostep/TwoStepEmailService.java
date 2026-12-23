package com.exiwave.identity.twostep;

import com.exiwave.common.audit.AuditService;
import com.exiwave.common.config.ExiWaveProperties;
import com.exiwave.common.crypto.Hashing;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import com.exiwave.common.mail.EmailSender;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.identity.AuthService;
import com.exiwave.identity.OtpChallenge;
import com.exiwave.identity.OtpChallengeRepository;
import com.exiwave.identity.TwoStepChallenge;
import com.exiwave.identity.TwoStepChallengeRepository;
import com.exiwave.identity.User;
import com.exiwave.identity.UserRepository;
import com.exiwave.identity.dto.AuthDtos.AuthResponse;
import com.exiwave.identity.dto.AuthDtos.TwoStepVerify;
import com.exiwave.identity.twostep.TwoStepEmailDtos.EmailSent;
import com.exiwave.identity.twostep.TwoStepEmailDtos.EmailState;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Locale;
import java.util.Optional;
import java.util.regex.Pattern;

/**
 * 22 Dec (owner, decision 3 = B): a recovery email for two-step verification, like WhatsApp.
 * <ul>
 *   <li>Add or change it: a 6-digit code is emailed to the new address; it becomes the recovery email only once
 *       that code is typed. It can be removed.</li>
 *   <li>Forgot PIN while signed in: the code can go to the recovery email instead of by SMS. It is the same
 *       code type as the SMS one, so {@code POST /auth/two-step/recover} finishes either.</li>
 *   <li>Forgot PIN on a new phone (signed out, after the number was verified): a code emailed to the recovery
 *       email turns the PIN off at once and finishes signing in, instead of waiting 7 days.</li>
 * </ul>
 * Codes are stored only as keyed hashes, bound to the account (and, for a new address, to that address).
 */
@Service
public class TwoStepEmailService {
    static final String PURPOSE_EMAIL_VERIFY = "TWO_STEP_EMAIL";
    static final String PURPOSE_RESET = "TWO_STEP_RESET";            // shared with the SMS "Forgot PIN" (AuthService)
    static final String PURPOSE_EMAIL_SIGN_IN = "TWO_STEP_MAIL_IN"; // otp_challenge.purpose is VARCHAR(16)
    private static final Pattern EMAIL = Pattern.compile("^[a-z0-9._%+'-]{1,64}@([a-z0-9-]{1,63}\\.)+[a-z]{2,24}$");
    private static final int CODE_LENGTH = 6;
    private static final Duration CODE_TTL = Duration.ofMinutes(15);
    private static final Duration RESEND_AFTER = Duration.ofSeconds(30);
    private static final int MAX_ATTEMPTS = 5;
    private static final String INVALID_CODE = "The code is incorrect or has expired.";

    private final UserRepository users;
    private final OtpChallengeRepository challenges;
    private final TwoStepChallengeRepository twoStep;
    private final EmailSender mail;
    private final RateLimiter rateLimiter;
    private final AuditService audit;
    private final ExiWaveProperties props;
    private final Clock clock;
    private final AuthService auth;

    public TwoStepEmailService(UserRepository users, OtpChallengeRepository challenges, TwoStepChallengeRepository twoStep, EmailSender mail,
                               RateLimiter rateLimiter, AuditService audit, ExiWaveProperties props, Clock clock, AuthService auth) {
        this.users = users;
        this.challenges = challenges;
        this.twoStep = twoStep;
        this.mail = mail;
        this.rateLimiter = rateLimiter;
        this.audit = audit;
        this.props = props;
        this.clock = clock;
        this.auth = auth;
    }

    // ------------------------------------------------------------- pure helpers

    /** Lower-cased and trimmed; null when it isn't an email address. */
    public static String normalize(String email) {
        if (email == null) return null;
        String e = email.trim().toLowerCase(Locale.ROOT);
        return e.length() <= 254 && EMAIL.matcher(e).matches() ? e : null;
    }

    /** "balu.k@gmail.com" -> "ba•••@gmail.com": enough to recognise, not to read. */
    public static String mask(String email) {
        if (email == null) return null;
        int at = email.indexOf('@');
        if (at <= 0) return "•••";
        String local = email.substring(0, at);
        return (local.length() <= 2 ? local.substring(0, 1) : local.substring(0, 2)) + "•••" + email.substring(at);
    }

    private String hash(User user, String key, String code) {
        return Hashing.hmacSha256Hex(props.security().hashPepper(), user.getPhoneHash() + ":" + key + code.trim());
    }

    // ------------------------------------------------------------- your recovery email

    @Transactional(readOnly = true)
    public EmailState state(AuthenticatedUser me) {
        User user = load(me);
        return new EmailState(user.getTwoStepEmail(), user.getTwoStepEmailPending(), mail.available());
    }

    /** Add or change: email a code to the new address. */
    @Transactional
    public EmailSent requestSet(AuthenticatedUser me, String email) {
        User user = load(me);
        if (!user.hasTwoStepPin()) throw ApiException.badRequest("Turn on two-step verification first.");
        String e = normalize(email);
        if (e == null) throw new ApiException(ErrorCode.VALIDATION_FAILED, "Enter a valid email address.");
        if (!mail.available()) throw new ApiException(ErrorCode.DEPENDENCY_UNAVAILABLE, "Email can't be sent right now. Please try again later.");
        rateLimiter.check("2sv:email:set:" + me.userId(), 5, Duration.ofHours(1));
        Instant now = clock.instant();
        waitBetweenCodes(user, PURPOSE_EMAIL_VERIFY, now);
        String code = Hashing.randomDigits(CODE_LENGTH);
        challenges.save(new OtpChallenge(user.getPhoneHash(), hash(user, me.userId() + ":2sve:" + e + ":", code), PURPOSE_EMAIL_VERIFY, now, now.plus(CODE_TTL)));
        user.setTwoStepEmailPending(e, now);
        users.save(user);
        boolean sent = mail.send(e, "Your ExiWave code: " + code,
                "Your code to add this email to ExiWave two-step verification is " + code + ".\n\n"
                        + "It expires in 15 minutes. If you didn't ask for this, you can ignore this email.\n\n— ExiWave");
        if (!sent) throw new ApiException(ErrorCode.DEPENDENCY_UNAVAILABLE, "We couldn't send the email. Check the address and try again.");
        audit.success(me.userId(), me.deviceId(), "TWO_STEP_EMAIL_CODE_SENT", "user", me.userId().toString());
        return new EmailSent(mask(e), CODE_LENGTH, CODE_TTL.getSeconds(), RESEND_AFTER.getSeconds(), true);
    }

    /** With the emailed code: the new address becomes the recovery email. */
    @Transactional(noRollbackFor = ApiException.class)
    public EmailState verifySet(AuthenticatedUser me, String code) {
        rateLimiter.check("2sv:email:verify:" + me.userId(), 10, Duration.ofMinutes(15));
        User user = load(me);
        String pending = user.getTwoStepEmailPending();
        if (pending == null) throw new ApiException(ErrorCode.VALIDATION_FAILED, INVALID_CODE);
        consume(user, PURPOSE_EMAIL_VERIFY, hash(user, me.userId() + ":2sve:" + pending + ":", code));
        user.confirmTwoStepEmail(clock.instant());
        users.save(user);
        audit.success(me.userId(), me.deviceId(), "TWO_STEP_EMAIL_SET", "user", me.userId().toString());
        return new EmailState(user.getTwoStepEmail(), null, mail.available());
    }

    @Transactional
    public void remove(AuthenticatedUser me) {
        User user = load(me);
        user.clearTwoStepEmail(clock.instant());
        users.save(user);
        audit.success(me.userId(), me.deviceId(), "TWO_STEP_EMAIL_REMOVED", "user", me.userId().toString());
    }

    // ------------------------------------------------------------- forgot PIN

    /** Signed in: the "Forgot PIN" code by email. Finished by {@code POST /auth/two-step/recover} (same as SMS). */
    @Transactional
    public EmailSent requestRecovery(AuthenticatedUser me) {
        User user = load(me);
        if (!user.hasTwoStepPin()) throw ApiException.badRequest("Two-step verification is already off.");
        String e = user.getTwoStepEmail();
        if (e == null) throw ApiException.badRequest("There's no recovery email on this account.");
        rateLimiter.check("2sv:rec:req:" + me.userId(), 5, Duration.ofHours(1));
        Instant now = clock.instant();
        waitBetweenCodes(user, PURPOSE_RESET, now);
        String code = Hashing.randomDigits(CODE_LENGTH);
        // The same key as AuthService's SMS code: phoneHash + ":" + userId + ":2sv:" + code.
        challenges.save(new OtpChallenge(user.getPhoneHash(), hash(user, me.userId() + ":2sv:", code), PURPOSE_RESET, now, now.plus(CODE_TTL)));
        boolean delivered = mail.send(e, "Your ExiWave code: " + code,
                "Your code to reset your ExiWave two-step verification PIN is " + code + ".\n\n"
                        + "It expires in 15 minutes. If you didn't ask for this, someone may be trying to get into your account: don't share this code.\n\n— ExiWave");
        audit.success(me.userId(), me.deviceId(), "TWO_STEP_RECOVERY_EMAIL_REQUESTED", "user", me.userId().toString());
        return new EmailSent(mask(e), CODE_LENGTH, CODE_TTL.getSeconds(), RESEND_AFTER.getSeconds(), delivered);
    }

    /** Signed out, on a new phone (number already verified): email a code to the recovery email. */
    @Transactional
    public EmailSent requestSignInCode(java.util.UUID challengeId, String clientIpHash) {
        rateLimiter.check("2sv:ip:" + clientIpHash, 30, Duration.ofMinutes(10));
        Instant now = clock.instant();
        TwoStepChallenge ch = usableChallenge(challengeId, now);
        User user = users.findById(ch.getUserId()).orElseThrow(() -> new ApiException(ErrorCode.VALIDATION_FAILED, "Please verify your number again."));
        String e = user.getTwoStepEmail();
        if (e == null) throw ApiException.badRequest("There's no recovery email on this account.");
        rateLimiter.check("2sv:email:signin:" + user.getId(), 5, Duration.ofHours(1));
        waitBetweenCodes(user, PURPOSE_EMAIL_SIGN_IN, now);
        String code = Hashing.randomDigits(CODE_LENGTH);
        challenges.save(new OtpChallenge(user.getPhoneHash(), hash(user, ch.getId() + ":2sve-signin:", code), PURPOSE_EMAIL_SIGN_IN, now, now.plus(CODE_TTL)));
        boolean delivered = mail.send(e, "Your ExiWave code: " + code,
                "Your code to sign in to ExiWave without your two-step PIN is " + code + ".\n\n"
                        + "Using it turns two-step verification off; you can turn it on again in Settings.\n"
                        + "If you didn't ask for this, someone may be trying to get into your account: don't share this code.\n\n— ExiWave");
        audit.success(user.getId(), null, "TWO_STEP_SIGNIN_EMAIL_REQUESTED", "user", user.getId().toString());
        return new EmailSent(mask(e), CODE_LENGTH, CODE_TTL.getSeconds(), RESEND_AFTER.getSeconds(), delivered);
    }

    /** With the emailed code: the PIN is turned off and the sign-in finishes on this phone. */
    @Transactional(noRollbackFor = ApiException.class)
    public AuthResponse verifySignInCode(java.util.UUID challengeId, String code, String clientIpHash) {
        rateLimiter.check("2sv:ip:" + clientIpHash, 30, Duration.ofMinutes(10));
        Instant now = clock.instant();
        TwoStepChallenge ch = usableChallenge(challengeId, now);
        User user = users.findById(ch.getUserId()).orElseThrow(() -> new ApiException(ErrorCode.VALIDATION_FAILED, "Please verify your number again."));
        rateLimiter.check("2sv:email:signin:verify:" + user.getId(), 10, Duration.ofMinutes(15));
        consume(user, PURPOSE_EMAIL_SIGN_IN, hash(user, ch.getId() + ":2sve-signin:", code));
        user.setTwoStepPin(null, now);
        users.save(user);
        audit.success(user.getId(), null, "TWO_STEP_DISABLED_BY_EMAIL", "user", user.getId().toString());
        // No PIN any more, so the usual two-step sign-in finishes without one (same device, session and rules).
        return auth.verifyTwoStep(new TwoStepVerify(ch.getId(), "000000"), clientIpHash);
    }

    // ------------------------------------------------------------- internals

    private User load(AuthenticatedUser me) {
        return users.findById(me.userId()).orElseThrow(() -> ApiException.notFound("User"));
    }

    private TwoStepChallenge usableChallenge(java.util.UUID id, Instant now) {
        return twoStep.findById(id).filter(c -> c.isUsable(now))
                .orElseThrow(() -> new ApiException(ErrorCode.VALIDATION_FAILED, "Please verify your number again."));
    }

    private void waitBetweenCodes(User user, String purpose, Instant now) {
        Optional<OtpChallenge> last = challenges.findFirstByPhoneHashAndPurposeOrderByCreatedAtDesc(user.getPhoneHash(), purpose);
        if (last.isPresent() && last.get().getCreatedAt().plus(RESEND_AFTER).isAfter(now)) {
            long wait = Duration.between(now, last.get().getCreatedAt().plus(RESEND_AFTER)).getSeconds();
            throw new ApiException(ErrorCode.TOO_MANY_ATTEMPTS, "Please wait " + Math.max(1, wait) + " seconds before requesting another code.");
        }
    }

    /** Checks the newest code of this kind; wrong codes count, 5 burn it. */
    private void consume(User user, String purpose, String expectedHash) {
        Instant now = clock.instant();
        OtpChallenge c = challenges.findFirstByPhoneHashAndPurposeOrderByCreatedAtDesc(user.getPhoneHash(), purpose)
                .orElseThrow(() -> new ApiException(ErrorCode.VALIDATION_FAILED, INVALID_CODE));
        if (!c.isUsable(now, MAX_ATTEMPTS)) throw new ApiException(ErrorCode.VALIDATION_FAILED, INVALID_CODE);
        if (!Hashing.constantTimeEquals(c.getCodeHash(), expectedHash)) {
            c.recordAttempt();
            challenges.save(c);
            throw new ApiException(ErrorCode.VALIDATION_FAILED, INVALID_CODE);
        }
        c.consume(now);
        challenges.save(c);
    }
}
