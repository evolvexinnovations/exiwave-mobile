package com.exiwave.circles.verification;

import com.exiwave.circles.Circle;
import com.exiwave.circles.verification.VerificationDtos.CommunityVerification;
import com.exiwave.circles.verification.VerificationPolicy.Sector;
import com.exiwave.common.audit.AuditService;
import com.exiwave.common.config.ExiWaveProperties;
import com.exiwave.common.crypto.Hashing;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import com.exiwave.common.mail.EmailSender;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import io.micrometer.core.instrument.MeterRegistry;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;

/**
 * Verify a community with an official work email (the manager proves they work for the organization):
 *  1. {@link #start}: the address must be an organization mailbox that fits the community's sector
 *     (never Gmail/Yahoo/Outlook/…, government = government domain, education = academic domain); a 6-digit
 *     code is emailed to it.
 *  2. {@link #confirm}: the right code proves the manager controls that official mailbox. It does NOT give the tick:
 *     the verification request (with that address as its contact email and the supporting documents) still has to
 *     be reviewed and approved by ExiWave on the review website, which then grants the sector badge.
 * Nothing can be self-granted over a reviewer's suspension or revocation. The address itself is never stored —
 * only its domain and a keyed hash.
 */
@Service
public class WorkEmailVerificationService {
    static final Duration CODE_TTL = Duration.ofMinutes(15);
    static final int MAX_ATTEMPTS = 5;
    /** A proven work email stays usable for a request this long. */
    static final Duration PROOF_VALID = Duration.ofDays(90);

    public record StartResult(String sentTo, Instant expiresAt, String domain) {}

    private final CommunityVerificationService verification;
    private final EmailCheckRepository checks;
    private final EmailSender mail;
    private final AuditService audit;
    private final RateLimiter rateLimiter;
    private final ExiWaveProperties props;
    private final MeterRegistry metrics;
    private final Clock clock;

    public WorkEmailVerificationService(CommunityVerificationService verification, EmailCheckRepository checks, EmailSender mail, AuditService audit,
                                        RateLimiter rateLimiter, ExiWaveProperties props, MeterRegistry metrics, Clock clock) {
        this.verification = verification; this.checks = checks; this.mail = mail; this.audit = audit;
        this.rateLimiter = rateLimiter; this.props = props; this.metrics = metrics; this.clock = clock;
    }

    @Transactional
    public StartResult start(AuthenticatedUser me, UUID circleId, String email, String orgName) {
        rateLimiter.check("verify:email:" + me.userId(), 5, Duration.ofHours(1));
        Circle c = verification.activeCircle(circleId);
        verification.requireManager(circleId, me);
        Sector sector = sectorOf(c);
        blockIfReviewerHold(c);
        if (!mail.available()) throw new ApiException(ErrorCode.DEPENDENCY_UNAVAILABLE, "Work-email verification isn't switched on yet. Please try again later.");
        Optional<WorkEmailPolicy.Problem> problem = WorkEmailPolicy.check(email, sector);
        if (problem.isPresent()) {
            metrics.counter("exiwave.verification.email", "outcome", problem.get().name().toLowerCase()).increment();
            throw ApiException.badRequest(WorkEmailPolicy.message(problem.get()));
        }
        String org = orgName == null ? "" : orgName.trim();
        if (org.isEmpty()) throw ApiException.badRequest("Enter the organization's name.");
        Instant now = clock.instant();
        if (checks.countByUserIdAndCreatedAtAfter(me.userId(), now.minus(Duration.ofDays(1))) >= 10) throw ApiException.badRequest("Too many attempts today. Try again tomorrow.");

        String normalized = WorkEmailPolicy.normalize(email);
        String domain = WorkEmailPolicy.domain(normalized);
        String code = Hashing.randomDigits(6);
        EmailCheck check = checks.save(new EmailCheck(c.getId(), me.userId(), domain, WorkEmailPolicy.keyed(props.security().hashPepper(), normalized), org.length() > 120 ? org.substring(0, 120) : org,
                sector.name(), keyed(c.getId() + ":" + code), now.plus(CODE_TTL), now));
        boolean sent = mail.send(normalized, "Your ExiWave verification code: " + code,
                "Your code to verify the community \"" + c.getName() + "\" on ExiWave is " + code + ".\n\n"
                        + "It expires in 15 minutes. If you didn't ask for this, you can ignore this email.\n\n— ExiWave");
        if (!sent) {
            checks.delete(check);
            throw new ApiException(ErrorCode.DEPENDENCY_UNAVAILABLE, "We couldn't send the email. Check the address and try again.");
        }
        audit.success(me.userId(), me.deviceId(), "VERIFICATION_EMAIL_SENT", "circle", c.getId().toString());
        metrics.counter("exiwave.verification.email", "outcome", "sent").increment();
        return new StartResult(WorkEmailPolicy.mask(normalized), check.getExpiresAt(), domain);
    }

    @Transactional(noRollbackFor = ApiException.class)
    public CommunityVerification confirm(AuthenticatedUser me, UUID circleId, String code) {
        rateLimiter.check("verify:email:confirm:" + me.userId(), 20, Duration.ofHours(1));
        Circle c = verification.activeCircle(circleId);
        verification.requireManager(circleId, me);
        Instant now = clock.instant();
        EmailCheck check = checks.findFirstByCircleIdAndVerifiedAtIsNullOrderByCreatedAtDesc(circleId)
                .filter(x -> x.getUserId().equals(me.userId()))
                .orElseThrow(() -> ApiException.badRequest("Ask for a new code first."));
        if (check.getExpiresAt().isBefore(now)) throw ApiException.badRequest("This code has expired. Ask for a new one.");
        if (check.getAttempts() >= MAX_ATTEMPTS) throw ApiException.badRequest("Too many wrong codes. Ask for a new one.");
        String given = code == null ? "" : code.replaceAll("\\D", "");
        if (!Hashing.constantTimeEquals(keyed(c.getId() + ":" + given), check.getCodeHash())) {
            check.failedAttempt();
            checks.save(check);
            metrics.counter("exiwave.verification.email", "outcome", "wrong_code").increment();
            throw ApiException.badRequest("That code isn't right. Check the email and try again.");
        }
        // The sector may have changed after the code was sent: the address was only checked for the old one.
        if (!check.getSector().equals(c.getSector())) throw ApiException.badRequest("The community's sector changed. Ask for a new code.");
        blockIfReviewerHold(c);
        check.verified(now);
        checks.save(check);
        // Proof of the mailbox only — the tick comes from a reviewer approving the documented request.
        verification.record(c, null, me.userId(), "WORK_EMAIL_VERIFIED", c.getVerificationStatus(), c.getVerificationStatus(), null,
                "Official email at " + check.getEmailDomain(), now);
        audit.success(me.userId(), me.deviceId(), "VERIFICATION_EMAIL_CONFIRMED", "circle", c.getId().toString());
        metrics.counter("exiwave.verification.email", "outcome", "verified").increment();
        return verification.community(me, circleId);
    }

    private static Sector sectorOf(Circle c) {
        if (c.getSector() == null) throw ApiException.badRequest("Choose the community's sector first.");
        return Sector.valueOf(c.getSector());
    }

    /** A reviewer's suspension or revocation can't be undone by the community itself. */
    private static void blockIfReviewerHold(Circle c) {
        String s = c.getVerificationStatus();
        if ("SUSPENDED".equals(s) || "REVOKED".equals(s)) throw ApiException.invalidState("Verification for this community is on hold. Contact ExiWave support.");
    }

    private String keyed(String v) { return Hashing.hmacSha256Hex(props.security().hashPepper(), "work-email:" + v); }
}
