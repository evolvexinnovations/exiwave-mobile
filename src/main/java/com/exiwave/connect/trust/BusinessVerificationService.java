package com.exiwave.connect.trust;

import com.exiwave.circles.verification.PlatformRole;
import com.exiwave.circles.verification.VerificationPolicy;
import com.exiwave.circles.verification.VerificationRepositories;
import com.exiwave.circles.verification.WorkEmailPolicy;
import com.exiwave.common.api.PageResponse;
import com.exiwave.common.audit.AuditService;
import com.exiwave.common.config.ExiWaveProperties;
import com.exiwave.common.crypto.Hashing;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import com.exiwave.common.events.DomainEvents;
import com.exiwave.common.mail.EmailSender;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.connect.access.ConnectAccess;
import com.exiwave.connect.access.OrgContext;
import com.exiwave.connect.access.Permission;
import com.exiwave.connect.domain.BusinessAccount;
import com.exiwave.connect.domain.ConnectEnums.*;
import com.exiwave.connect.domain.ConnectRepositories;
import com.exiwave.connect.domain.OrgMember;
import com.exiwave.connect.domain.Organization;
import com.exiwave.connect.trust.FraudChecks.Finding;
import com.exiwave.connect.trust.FraudChecks.Severity;
import com.exiwave.connect.trust.TrustDtos.*;
import com.exiwave.identity.UserService;
import io.micrometer.core.instrument.MeterRegistry;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.data.domain.PageRequest;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.*;

/**
 * Category ticks for business accounts — the same rules as community verification:
 * <ol>
 *   <li>the owner proves an <b>official work email</b> with an emailed code (personal mailboxes refused; government and
 *       education categories need a government / academic domain);</li>
 *   <li>submits the <b>legal details and documents</b>; automatic <b>fraud checks</b> run on submission (blocking problems stop
 *       it, the rest are scored and shown to the reviewer);</li>
 *   <li>an <b>ExiWave reviewer</b> who doesn't belong to the organization approves it — only then the tick appears.</li>
 * </ol>
 * Customer reports put a business on hold automatically. Nothing here can be set by the client: statuses, scores, reviewers
 * and timestamps are decided on the server, and every change is in the history and the audit log.
 */
@Service
public class BusinessVerificationService {
    static final Duration CODE_TTL = Duration.ofMinutes(15);
    static final int MAX_CODE_ATTEMPTS = 5;
    static final Duration PROOF_VALID = Duration.ofDays(90);
    static final Duration RESUBMIT_COOLDOWN = Duration.ofHours(24);
    static final int MAX_REQUESTS_PER_30_DAYS = 5;
    static final Set<String> OPEN = Set.of("DRAFT", "PENDING", "NEEDS_INFO");

    private final ConnectRepositories.BusinessAccounts accounts;
    private final ConnectRepositories.Organizations orgs;
    private final ConnectRepositories.Members members;
    private final TrustRepositories.Requests requests;
    private final TrustRepositories.Evidence evidence;
    private final TrustRepositories.EmailChecks emailChecks;
    private final TrustRepositories.Events history;
    private final TrustRepositories.Reports reports;
    private final VerificationRepositories.Roles reviewerRoles;
    private final ConnectAccess access;
    private final UserService users;
    private final EmailSender mail;
    private final AuditService audit;
    private final ApplicationEventPublisher events;
    private final RateLimiter rateLimiter;
    private final MeterRegistry metrics;
    private final ExiWaveProperties props;
    private final TrustProperties trust;
    private final Clock clock;

    public BusinessVerificationService(ConnectRepositories.BusinessAccounts accounts, ConnectRepositories.Organizations orgs, ConnectRepositories.Members members,
                                       TrustRepositories.Requests requests, TrustRepositories.Evidence evidence, TrustRepositories.EmailChecks emailChecks,
                                       TrustRepositories.Events history, TrustRepositories.Reports reports, VerificationRepositories.Roles reviewerRoles,
                                       ConnectAccess access, UserService users, EmailSender mail, AuditService audit, ApplicationEventPublisher events,
                                       RateLimiter rateLimiter, MeterRegistry metrics, ExiWaveProperties props, TrustProperties trust, Clock clock) {
        this.accounts = accounts; this.orgs = orgs; this.members = members; this.requests = requests; this.evidence = evidence;
        this.emailChecks = emailChecks; this.history = history; this.reports = reports; this.reviewerRoles = reviewerRoles; this.access = access;
        this.users = users; this.mail = mail; this.audit = audit; this.events = events; this.rateLimiter = rateLimiter; this.metrics = metrics;
        this.props = props; this.trust = trust; this.clock = clock;
    }

    // ================================================================ owner: work email

    @Transactional
    public EmailSent startEmail(AuthenticatedUser me, UUID orgId, UUID businessId, String email, String categoryRaw) {
        rateLimiter.check("biz-verify:email:" + me.userId(), 5, Duration.ofHours(1));
        OrgContext ctx = access.require(me, orgId, Permission.ORG_MANAGE);
        BusinessAccount b = business(ctx, businessId);
        blockIfHeld(b);
        Industry category = parseCategory(categoryRaw == null ? (b.getCategory() == null ? null : b.getCategory().name()) : categoryRaw);
        if (!mail.available()) throw new ApiException(ErrorCode.DEPENDENCY_UNAVAILABLE, "Work-email verification isn't switched on yet. Please try again later.");
        WorkEmailPolicy.check(email, sectorFor(category)).ifPresent(p -> { throw ApiException.badRequest(emailMessage(p, category)); });
        Instant now = clock.instant();
        if (emailChecks.countByUserIdAndCreatedAtAfter(me.userId(), now.minus(Duration.ofDays(1))) >= 10) throw ApiException.badRequest("Too many attempts today. Try again tomorrow.");
        String normalized = WorkEmailPolicy.normalize(email);
        String domain = WorkEmailPolicy.domain(normalized);
        String code = Hashing.randomDigits(6);
        TrustRecords.EmailCheck check = emailChecks.save(new TrustRecords.EmailCheck(b.getId(), me.userId(), domain, emailHash(normalized), category.name(),
                codeHash(b.getId(), code), now.plus(CODE_TTL), now));
        boolean sent = mail.send(normalized, "Your ExiWave verification code: " + code,
                "Your code to verify the business \"" + b.getDisplayName() + "\" (@" + b.getHandle() + ") on ExiWave is " + code + ".\n\n"
                        + "It expires in 15 minutes. If you didn't ask for this, you can ignore this email.\n\n— ExiWave");
        if (!sent) { emailChecks.delete(check); throw new ApiException(ErrorCode.DEPENDENCY_UNAVAILABLE, "We couldn't send the email. Check the address and try again."); }
        audit.recordOrg(orgId, me.userId(), me.deviceId(), "BUSINESS_VERIFICATION_EMAIL_SENT", "business_account", b.getId().toString(), "SUCCESS", domain);
        return new EmailSent(WorkEmailPolicy.mask(normalized), check.getExpiresAt(), domain);
    }

    @Transactional(noRollbackFor = ApiException.class)
    public EmailSent confirmEmail(AuthenticatedUser me, UUID orgId, UUID businessId, String code) {
        rateLimiter.check("biz-verify:email:confirm:" + me.userId(), 20, Duration.ofHours(1));
        OrgContext ctx = access.require(me, orgId, Permission.ORG_MANAGE);
        BusinessAccount b = business(ctx, businessId);
        Instant now = clock.instant();
        TrustRecords.EmailCheck check = emailChecks.findFirstByBusinessAccountIdAndVerifiedAtIsNullOrderByCreatedAtDesc(b.getId())
                .filter(x -> x.getUserId().equals(me.userId())).orElseThrow(() -> ApiException.badRequest("Ask for a new code first."));
        if (check.getExpiresAt().isBefore(now)) throw ApiException.badRequest("This code has expired. Ask for a new one.");
        if (check.getAttempts() >= MAX_CODE_ATTEMPTS) throw ApiException.badRequest("Too many wrong codes. Ask for a new one.");
        String given = code == null ? "" : code.replaceAll("\\D", "");
        if (!Hashing.constantTimeEquals(codeHash(b.getId(), given), check.getCodeHash())) {
            check.failedAttempt();
            emailChecks.save(check);
            throw ApiException.badRequest("That code isn't right. Check the email and try again.");
        }
        blockIfHeld(b);
        check.verified(now);
        emailChecks.save(check);
        record(b, null, me.userId(), "WORK_EMAIL_VERIFIED", b.getTickStatus(), b.getTickStatus(), "Official email at " + check.getEmailDomain(), now);
        audit.recordOrg(orgId, me.userId(), me.deviceId(), "BUSINESS_VERIFICATION_EMAIL_CONFIRMED", "business_account", b.getId().toString(), "SUCCESS", check.getEmailDomain());
        return new EmailSent(null, null, check.getEmailDomain());
    }

    // ================================================================ owner: request

    @Transactional(readOnly = true)
    public RequestView latest(UUID businessId) {
        return requests.findFirstByBusinessAccountIdOrderByCreatedAtDesc(businessId).map(this::requestView).orElse(null);
    }

    @Transactional(readOnly = true)
    public String cannotRequestReason(BusinessAccount b, Instant now) {
        if (requests.findFirstByBusinessAccountIdAndStatusIn(b.getId(), OPEN).isPresent()) return "A verification request is already open.";
        if ("SUSPENDED".equals(b.getTickStatus()) || "REVOKED".equals(b.getTickStatus())) return "Verification is on hold. Contact ExiWave support.";
        if (b.getStatus() == BusinessStatus.SUSPENDED) return "This business account is suspended by ExiWave.";
        if (requests.countByBusinessAccountIdAndCreatedAtAfter(b.getId(), now.minus(Duration.ofDays(30))) >= MAX_REQUESTS_PER_30_DAYS) return "Too many requests this month. Try again later.";
        Optional<BusinessVerificationRequest> last = requests.findFirstByBusinessAccountIdOrderByCreatedAtDesc(b.getId());
        if (last.isPresent() && "REJECTED".equals(last.get().getStatus()) && last.get().getDecidedAt() != null
                && last.get().getDecidedAt().plus(RESUBMIT_COOLDOWN).isAfter(now)) return "You can apply again 24 hours after a rejection.";
        return null;
    }

    @Transactional(readOnly = true)
    public String provenEmailDomain(BusinessAccount b, Instant now) {
        return emailChecks.findFirstByBusinessAccountIdAndVerifiedAtAfterOrderByVerifiedAtDesc(b.getId(), now.minus(PROOF_VALID))
                .map(TrustRecords.EmailCheck::getEmailDomain).orElse(null);
    }

    @Transactional
    public RequestView start(AuthenticatedUser me, UUID orgId, UUID businessId, CreateRequest req) {
        rateLimiter.check("biz-verify:start:" + me.userId(), 10, Duration.ofHours(1));
        OrgContext ctx = access.require(me, orgId, Permission.ORG_MANAGE);
        BusinessAccount b = business(ctx, businessId);
        Instant now = clock.instant();
        String why = cannotRequestReason(b, now);
        if (why != null) throw why.startsWith("A verification request") ? ApiException.conflict(why) : ApiException.badRequest(why);
        Industry category = parseCategory(req.category());
        String type = req.registrationType().trim().toUpperCase(Locale.ROOT);
        if (!FraudChecks.registrationTypes(category).contains(type))
            throw ApiException.badRequest("For " + label(category) + " use one of: " + String.join(", ", new TreeSet<>(FraudChecks.registrationTypes(category))) + ".");
        FraudChecks.registrationProblem(type, req.registrationNumber()).ifPresent(p -> { throw ApiException.badRequest(p); });
        String website = blankToNull(req.website());
        if (website != null && FraudChecks.host(website).isBlank()) throw ApiException.badRequest("Enter a valid website address.");
        BusinessVerificationRequest r = new BusinessVerificationRequest(b.getId(), ctx.orgId(), me.userId(), category.name(), req.legalName().trim(), type,
                blankToNull(req.registrationNumber()) == null ? null : req.registrationNumber().trim().toUpperCase(Locale.ROOT),
                WorkEmailPolicy.normalize(req.contactEmail()), website, blankToNull(req.address()), blankToNull(req.note()), now);
        try { requests.saveAndFlush(r); }
        catch (org.springframework.dao.DataIntegrityViolationException dup) { throw ApiException.conflict("A verification request is already open."); }
        record(b, r, me.userId(), "REQUEST_CREATED", null, null, label(category), now);
        audit.recordOrg(orgId, me.userId(), me.deviceId(), "BUSINESS_VERIFICATION_REQUEST_CREATED", "business_account", b.getId().toString(), "SUCCESS", category.name());
        return requestView(r);
    }

    @Transactional
    public RequestView addEvidence(AuthenticatedUser me, UUID orgId, UUID requestId, String fileName, String contentType, byte[] data) {
        rateLimiter.check("biz-verify:evidence:" + me.userId(), 30, Duration.ofHours(1));
        OrgContext ctx = access.require(me, orgId, Permission.ORG_MANAGE);
        BusinessVerificationRequest r = ownRequest(ctx, requestId);
        if (!Set.of("DRAFT", "NEEDS_INFO").contains(r.getStatus())) throw ApiException.invalidState("Documents can only be added before submitting or when more information was requested.");
        String type = contentType == null ? "" : contentType.split(";")[0].trim().toLowerCase(Locale.ROOT);
        if (!VerificationPolicy.EVIDENCE_TYPES.contains(type)) throw new ApiException(ErrorCode.UNSUPPORTED_MEDIA_TYPE, "Upload a PDF, JPEG or PNG file.");
        if (data.length == 0) throw ApiException.badRequest("The file is empty.");
        if (data.length > VerificationPolicy.MAX_EVIDENCE_BYTES) throw new ApiException(ErrorCode.PAYLOAD_TOO_LARGE, "Each document must be 5 MB or smaller.");
        if (!VerificationPolicy.bytesMatchType(type, data)) throw new ApiException(ErrorCode.UNSUPPORTED_MEDIA_TYPE, "The file's contents don't match its type.");
        if (evidence.countByRequestId(requestId) >= VerificationPolicy.MAX_EVIDENCE_FILES) throw ApiException.badRequest("You can attach up to 5 documents.");
        evidence.save(new TrustRecords.Evidence(requestId, sanitizeFileName(fileName, type), type, data, Hashing.sha256Hex(data), me.userId(), clock.instant()));
        audit.recordOrg(orgId, me.userId(), me.deviceId(), "BUSINESS_VERIFICATION_EVIDENCE_ADDED", "business_verification_request", requestId.toString(), "SUCCESS", null);
        return requestView(r);
    }

    @Transactional
    public RequestView removeEvidence(AuthenticatedUser me, UUID orgId, UUID requestId, UUID evidenceId) {
        OrgContext ctx = access.require(me, orgId, Permission.ORG_MANAGE);
        BusinessVerificationRequest r = ownRequest(ctx, requestId);
        if (!"DRAFT".equals(r.getStatus())) throw ApiException.invalidState("Submitted documents can't be removed.");
        evidence.delete(evidence.findByIdAndRequestId(evidenceId, requestId).orElseThrow(() -> ApiException.notFound("Document")));
        return requestView(r);
    }

    /** Runs the automatic fraud checks: any BLOCK finding stops the submission with its message. */
    @Transactional(noRollbackFor = ApiException.class)
    public RequestView submit(AuthenticatedUser me, UUID orgId, UUID requestId) {
        OrgContext ctx = access.require(me, orgId, Permission.ORG_MANAGE);
        BusinessVerificationRequest r = ownRequest(ctx, requestId);
        if (!"DRAFT".equals(r.getStatus())) throw ApiException.invalidState("This request was already submitted.");
        BusinessAccount b = accounts.findById(r.getBusinessAccountId()).orElseThrow(() -> ApiException.notFound("Business account"));
        blockIfHeld(b);
        Instant now = clock.instant();
        List<Finding> findings = fraudChecks(b, ctx.org(), r, now);
        List<Finding> blocking = findings.stream().filter(f -> f.severity() == Severity.BLOCK).toList();
        if (!blocking.isEmpty()) {
            metrics.counter("exiwave.connect.trust.submit", "outcome", "blocked").increment();
            throw ApiException.badRequest(String.join(" ", blocking.stream().map(Finding::message).toList()));
        }
        r.risk(FraudChecks.score(findings), FraudChecks.encode(findings), now);
        String before = b.getTickStatus();
        r.submit(now);
        // A business that already has a tick keeps it while a renewal / category change is reviewed.
        if (!b.tickActive(now)) b.setTick("PENDING", null, null, now);
        b.setUpdatedAt(now);
        requests.save(r); accounts.save(b);
        record(b, r, me.userId(), "SUBMITTED", before, b.getTickStatus(), "risk " + r.getRiskScore(), now);
        audit.recordOrg(orgId, me.userId(), me.deviceId(), "BUSINESS_VERIFICATION_SUBMITTED", "business_account", b.getId().toString(), "SUCCESS", "risk " + r.getRiskScore());
        metrics.counter("exiwave.connect.trust.submit", "outcome", "submitted", "category", r.getCategory()).increment();
        notifyReviewers(r, "submitted");
        return requestView(r);
    }

    @Transactional
    public RequestView respond(AuthenticatedUser me, UUID orgId, UUID requestId, Respond req) {
        OrgContext ctx = access.require(me, orgId, Permission.ORG_MANAGE);
        BusinessVerificationRequest r = ownRequest(ctx, requestId);
        if (!"NEEDS_INFO".equals(r.getStatus())) throw ApiException.invalidState("No information was requested.");
        Instant now = clock.instant();
        r.respond(req.message().trim(), now);
        requests.save(r);
        record(accounts.findById(r.getBusinessAccountId()).orElseThrow(), r, me.userId(), "INFO_PROVIDED", null, null, null, now);
        notifyReviewers(r, "info-provided");
        return requestView(r);
    }

    @Transactional
    public RequestView withdraw(AuthenticatedUser me, UUID orgId, UUID requestId) {
        OrgContext ctx = access.require(me, orgId, Permission.ORG_MANAGE);
        BusinessVerificationRequest r = ownRequest(ctx, requestId);
        if (!r.open()) throw ApiException.invalidState("This request is already closed.");
        Instant now = clock.instant();
        BusinessAccount b = accounts.findById(r.getBusinessAccountId()).orElseThrow();
        String before = b.getTickStatus();
        r.withdraw(now);
        if ("PENDING".equals(before)) b.setTick("UNVERIFIED", null, null, now).setUpdatedAt(now);
        requests.save(r); accounts.save(b);
        record(b, r, me.userId(), "WITHDRAWN", before, b.getTickStatus(), null, now);
        return requestView(r);
    }

    /** Documents: the organization's managers (own request) or a reviewer. Nobody else. */
    @Transactional(readOnly = true)
    public TrustRecords.Evidence evidenceFor(AuthenticatedUser me, UUID requestId, UUID evidenceId) {
        BusinessVerificationRequest r = requests.findById(requestId).orElseThrow(() -> ApiException.notFound("Document"));
        boolean manager = members.findByOrgIdAndUserId(r.getOrgId(), me.userId()).filter(OrgMember::isActive)
                .filter(m -> Permission.of(m.getRole()).contains(Permission.ORG_MANAGE)).isPresent();
        if (!manager && !isReviewer(me.userId())) {
            audit.denied(me.userId(), me.deviceId(), "BUSINESS_VERIFICATION_EVIDENCE_READ", "business_verification_request", requestId.toString(), "NOT_ALLOWED");
            throw ApiException.notFound("Document");
        }
        TrustRecords.Evidence e = evidence.findByIdAndRequestId(evidenceId, requestId).orElseThrow(() -> ApiException.notFound("Document"));
        audit.record(me.userId(), me.deviceId(), "BUSINESS_VERIFICATION_EVIDENCE_READ", "business_verification_request", requestId.toString(), "SUCCESS", null);
        return e;
    }

    // ================================================================ fraud checks

    List<Finding> fraudChecks(BusinessAccount b, Organization org, BusinessVerificationRequest r, Instant now) {
        List<Finding> out = new ArrayList<>();
        Industry category = Industry.valueOf(r.getCategory());
        // Identity: an official mailbox the applicant proved with a code, fitting the category.
        String email = r.getContactEmail();
        Optional<WorkEmailPolicy.Problem> emailProblem = WorkEmailPolicy.check(email, sectorFor(category));
        boolean noDomain = noDomainRoute(r);
        if (noDomain) out.add(new Finding("NO_WORK_EMAIL", Severity.HIGH, "No email on the business's own domain (" + WorkEmailPolicy.mask(WorkEmailPolicy.normalize(email))
                + ") — identity rests on the GSTIN and documents. Check the GSTIN on the GST portal (legal name, address, active) and phone the business before approving."));
        else if (emailProblem.isPresent()) out.add(new Finding("WORK_EMAIL", Severity.BLOCK, emailMessage(emailProblem.get(), category)
                + (emailProblem.get() == WorkEmailPolicy.Problem.PERSONAL_MAILBOX && FraudChecks.noDomainRouteAllowed(category)
                   ? " No email on your own domain? Choose GSTIN as the registration, enter a valid GSTIN and attach " + FraudChecks.NO_DOMAIN_DOCUMENTS + " documents." : "")));
        else if (emailChecks.findFirstByBusinessAccountIdAndEmailHashAndVerifiedAtAfterOrderByVerifiedAtDesc(b.getId(), emailHash(WorkEmailPolicy.normalize(email)), now.minus(PROOF_VALID)).isEmpty())
            out.add(new Finding("WORK_EMAIL_UNPROVEN", Severity.BLOCK, "Verify your official work email first — we'll email a 6-digit code to " + WorkEmailPolicy.mask(WorkEmailPolicy.normalize(email)) + "."));
        // Documents and registration
        int docs = (int) evidence.countByRequestId(r.getId());
        int need = documentsNeeded(r);
        if (docs < need) out.add(new Finding("DOCUMENTS", Severity.BLOCK, "Attach at least " + need + (need == 1 ? " document" : " documents") + " (registration certificate, GST certificate, licence or official letter)."));
        FraudChecks.registrationProblem(r.getRegistrationType(), r.getRegistrationNumber()).ifPresent(p -> out.add(new Finding("REGISTRATION", Severity.BLOCK, p)));
        if (r.getRegistrationNumber() != null && requests.sameRegistrationElsewhere(r.getRegistrationNumber(), b.getId(), org.getId()) > 0)
            out.add(new Finding("REGISTRATION_REUSED", Severity.HIGH, "Another organization's business uses the same registration number."));
        for (TrustRepositories.EvidenceMeta m : evidence.metaFor(r.getId())) {
            if (evidence.sameFileElsewhere(m.sha256(), b.getId(), org.getId()) > 0) {
                out.add(new Finding("DOCUMENT_REUSED", Severity.HIGH, "\"" + m.fileName() + "\" was also submitted by another organization's business."));
                break;
            }
        }
        // Names that pretend to be someone else
        out.addAll(FraudChecks.nameChecks(b.getDisplayName(), b.getHandle(), r.getLegalName()));
        // Domains
        String emailDomain = WorkEmailPolicy.domain(WorkEmailPolicy.normalize(email));
        if (emailProblem.isEmpty() && emailChecks.domainUsedByOtherOrgs(emailDomain, org.getId()) > 0)
            out.add(new Finding("EMAIL_DOMAIN_SHARED", Severity.MEDIUM, "Businesses of another organization proved mailboxes on " + emailDomain + "."));
        if (r.getWebsite() == null) out.add(new Finding("NO_WEBSITE", Severity.LOW, "No website was given."));
        else if (emailProblem.isEmpty() && !FraudChecks.baseDomain(FraudChecks.host(r.getWebsite())).equals(FraudChecks.baseDomain(emailDomain)))
            out.add(new Finding("WEBSITE_MISMATCH", Severity.MEDIUM, "The website (" + FraudChecks.host(r.getWebsite()) + ") and the work email (" + emailDomain + ") are on different domains."));
        // History
        if (org.getCreatedAt() != null && org.getCreatedAt().isAfter(now.minus(Duration.ofDays(3))))
            out.add(new Finding("NEW_ORGANIZATION", Severity.LOW, "The organization was created less than 3 days ago."));
        long open = reports.countByBusinessAccountIdAndStatusAndCreatedAtAfter(b.getId(), "OPEN", now.minus(Duration.ofDays(90)));
        if (open > 0) out.add(new Finding("CUSTOMER_REPORTS", open >= 3 ? Severity.HIGH : Severity.MEDIUM, open + " open customer report" + (open == 1 ? "" : "s") + " in the last 90 days."));
        requests.findFirstByBusinessAccountIdAndStatusOrderByDecidedAtDesc(b.getId(), "REJECTED")
                .filter(x -> x.getDecidedAt() != null && x.getDecidedAt().isAfter(now.minus(Duration.ofDays(90))))
                .ifPresent(x -> out.add(new Finding("RECENTLY_REJECTED", Severity.MEDIUM, "A request was rejected on " + x.getDecidedAt().toString().substring(0, 10) + ": " + x.getDecisionReason())));
        return out;
    }

    // ================================================================ reviewers

    public boolean isReviewer(UUID userId) {
        if (access.platformRole(userId).isPresent()) return true;
        return reviewerRoles.findByUserId(userId).stream().map(PlatformRole::getRole)
                .anyMatch(r -> r.equals("VERIFICATION_REVIEWER") || r.equals("VERIFICATION_ADMIN"));
    }

    private boolean isAdminReviewer(UUID userId) {
        if (access.platformRole(userId).orElse(null) == com.exiwave.connect.domain.ConnectEnums.PlatformRole.SUPER_ADMIN) return true;
        return reviewerRoles.findByUserId(userId).stream().anyMatch(r -> r.getRole().equals("VERIFICATION_ADMIN"));
    }

    private void requireReviewer(AuthenticatedUser me) {
        if (!isReviewer(me.userId())) {
            audit.denied(me.userId(), me.deviceId(), "BUSINESS_VERIFICATION_REVIEW", "user", me.userId().toString(), "NOT_A_REVIEWER");
            throw ApiException.forbidden("Only ExiWave verification reviewers can do that.");
        }
    }

    /**
     * Nobody reviews a business of an organization they belong to, or their own request. A super administrator may
     * (a one-person setup has no second reviewer) — the override is written to the history and the audit log.
     */
    private String conflictNote(AuthenticatedUser me, BusinessVerificationRequest r) {
        boolean member = members.findByOrgIdAndUserId(r.getOrgId(), me.userId()).filter(OrgMember::isActive).isPresent();
        if (!member && !r.getApplicantId().equals(me.userId())) return null;
        if (access.platformRole(me.userId()).orElse(null) == com.exiwave.connect.domain.ConnectEnums.PlatformRole.SUPER_ADMIN) {
            audit.record(me.userId(), me.deviceId(), "BUSINESS_VERIFICATION_CONFLICT_OVERRIDE", "business_verification_request", r.getId().toString(), "SUCCESS", "super admin reviewed own organization");
            return " [reviewed by a super administrator who belongs to this organization]";
        }
        audit.denied(me.userId(), me.deviceId(), "BUSINESS_VERIFICATION_REVIEW", "business_verification_request", r.getId().toString(), "CONFLICT_OF_INTEREST");
        throw ApiException.forbidden("You can't review a business of an organization you belong to.");
    }

    @Transactional(readOnly = true)
    public Summary summary(AuthenticatedUser me) {
        requireReviewer(me);
        Map<String, Long> byCat = new TreeMap<>();
        for (BusinessVerificationRequest r : requests.queueOpen(PageRequest.of(0, 500)).getContent()) byCat.merge(r.getCategory(), 1L, Long::sum);
        return new Summary(requests.countByStatus("PENDING"), requests.countByStatus("NEEDS_INFO"), requests.countByStatus("APPROVED"), requests.countByStatus("REJECTED"), byCat);
    }

    @Transactional(readOnly = true)
    public PageResponse<QueueItem> queue(AuthenticatedUser me, String status, int page, int size) {
        requireReviewer(me);
        if (status != null && !Set.of("PENDING", "NEEDS_INFO", "APPROVED", "REJECTED", "WITHDRAWN").contains(status)) throw ApiException.badRequest("Unknown status.");
        var pr = PageRequest.of(Math.max(page, 0), Math.min(Math.max(size, 1), 100));
        var p = status == null ? requests.queueOpen(pr) : requests.queueByStatus(status, pr);
        return PageResponse.from(p, r -> {
            BusinessAccount b = accounts.findById(r.getBusinessAccountId()).orElse(null);
            Organization o = orgs.findById(r.getOrgId()).orElse(null);
            int high = (int) FraudChecks.decode(r.getRiskFlags()).stream().filter(f -> f.severity() == Severity.HIGH).count();
            return new QueueItem(r.getId(), r.getBusinessAccountId(), b == null ? "" : b.getHandle(), b == null ? "" : b.getDisplayName(), o == null ? "" : o.getName(),
                    r.getCategory(), r.getStatus(), r.getRiskScore(), high, r.getSubmittedAt(), (int) evidence.countByRequestId(r.getId()));
        });
    }

    @Transactional(readOnly = true)
    public ReviewDetail detail(AuthenticatedUser me, UUID requestId) {
        requireReviewer(me);
        BusinessVerificationRequest r = request(requestId);
        BusinessAccount b = accounts.findById(r.getBusinessAccountId()).orElseThrow(() -> ApiException.notFound("Business account"));
        Organization o = orgs.findById(r.getOrgId()).orElse(null);
        var applicant = users.publicProfiles(List.of(r.getApplicantId())).get(r.getApplicantId());
        Instant now = clock.instant();
        boolean proven = r.getContactEmail() != null && emailChecks.findFirstByBusinessAccountIdAndEmailHashAndVerifiedAtAfterOrderByVerifiedAtDesc(
                b.getId(), emailHash(r.getContactEmail()), now.minus(PROOF_VALID)).isPresent();
        return new ReviewDetail(r.getId(), b.getId(), b.getHandle(), b.getDisplayName(), b.getAbout(), r.getOrgId(), o == null ? "" : o.getName(),
                o == null ? null : o.getWebsite(), o == null ? null : o.getCreatedAt(), r.getApplicantId(), applicant == null ? "" : applicant.displayName(),
                r.getStatus(), r.getCategory(), r.getLegalName(), r.getRegistrationType(), r.getRegistrationNumber(), r.getContactEmail(), proven,
                r.getWebsite(), r.getAddress(), r.getApplicantNote(), r.getDeclarationAt(), r.getInfoRequest(), r.getApplicantResponse(),
                r.getDecisionReason(), r.getReviewerNotes(), r.getSubmittedAt(), r.getDecidedAt(), r.getRiskScore(),
                FraudChecks.decode(r.getRiskFlags()).stream().map(FindingView::of).toList(), documents(r.getId()), tick(b, now),
                reports.countByBusinessAccountIdAndStatusAndCreatedAtAfter(b.getId(), "OPEN", now.minus(Duration.ofDays(365))), historyOf(b.getId()));
    }

    @Transactional
    public ReviewDetail approve(AuthenticatedUser me, UUID requestId, Approve req) {
        requireReviewer(me);
        BusinessVerificationRequest r = request(requestId);
        String override = conflictNote(me, r);
        if (!"PENDING".equals(r.getStatus())) throw ApiException.invalidState("Only pending requests can be approved.");
        BusinessAccount b = accounts.findById(r.getBusinessAccountId()).orElseThrow();
        if ("SUSPENDED".equals(b.getTickStatus()) || "REVOKED".equals(b.getTickStatus())) throw ApiException.invalidState("This business's verification is on hold. Reinstate it first.");
        boolean high = FraudChecks.decode(r.getRiskFlags()).stream().anyMatch(f -> f.severity() == Severity.HIGH);
        if (high && !req.risksAcknowledged()) throw ApiException.badRequest("This request has high-risk findings. Confirm you checked each of them before approving.");
        if (evidence.countByRequestId(requestId) < documentsNeeded(r)) throw ApiException.badRequest("Not enough supporting documents for this category.");
        Instant now = clock.instant();
        String before = b.getTickStatus();
        int days = req.validDays() == null ? trust.tickValidDays() : req.validDays();
        String reason = req.reason().trim() + (override == null ? "" : override);
        r.approve(me.userId(), reason.length() > 500 ? reason.substring(0, 500) : reason, blankToNull(req.notes()), now);
        b.setCategory(Industry.valueOf(r.getCategory())).setTick("VERIFIED", now.plus(Duration.ofDays(days)), me.userId(), now).setUpdatedAt(now);
        requests.save(r); accounts.save(b);
        record(b, r, me.userId(), "APPROVED", before, "VERIFIED", reason + (high ? " (high-risk findings checked)" : ""), now);
        audit.recordOrg(r.getOrgId(), me.userId(), me.deviceId(), "BUSINESS_VERIFICATION_APPROVED", "business_account", b.getId().toString(), "SUCCESS", r.getCategory());
        metrics.counter("exiwave.connect.trust.decisions", "outcome", "approved").increment();
        notifyOwners(b, "approved");
        return detail(me, requestId);
    }

    @Transactional
    public ReviewDetail reject(AuthenticatedUser me, UUID requestId, Decision req) {
        requireReviewer(me);
        BusinessVerificationRequest r = request(requestId);
        conflictNote(me, r);
        if (!Set.of("PENDING", "NEEDS_INFO").contains(r.getStatus())) throw ApiException.invalidState("Only open requests can be rejected.");
        BusinessAccount b = accounts.findById(r.getBusinessAccountId()).orElseThrow();
        Instant now = clock.instant();
        String before = b.getTickStatus();
        r.reject(me.userId(), req.reason().trim(), blankToNull(req.notes()), now);
        if ("PENDING".equals(before)) b.setTick("REJECTED", null, null, now).setUpdatedAt(now);
        requests.save(r); accounts.save(b);
        record(b, r, me.userId(), "REJECTED", before, b.getTickStatus(), req.reason(), now);
        audit.recordOrg(r.getOrgId(), me.userId(), me.deviceId(), "BUSINESS_VERIFICATION_REJECTED", "business_account", b.getId().toString(), "SUCCESS", null);
        metrics.counter("exiwave.connect.trust.decisions", "outcome", "rejected").increment();
        notifyOwners(b, "rejected");
        return detail(me, requestId);
    }

    @Transactional
    public ReviewDetail requestInfo(AuthenticatedUser me, UUID requestId, AskInfo req) {
        requireReviewer(me);
        BusinessVerificationRequest r = request(requestId);
        conflictNote(me, r);
        if (!"PENDING".equals(r.getStatus())) throw ApiException.invalidState("Only pending requests can ask for more information.");
        Instant now = clock.instant();
        r.needInfo(me.userId(), req.message().trim(), blankToNull(req.notes()), now);
        requests.save(r);
        BusinessAccount b = accounts.findById(r.getBusinessAccountId()).orElseThrow();
        record(b, r, me.userId(), "INFO_REQUESTED", null, null, req.message(), now);
        notifyOwners(b, "info-requested");
        return detail(me, requestId);
    }

    /** suspend (any reviewer, reversible) · reinstate / revoke (verification admins and super admins). */
    @Transactional
    public TickView tickAction(AuthenticatedUser me, UUID businessId, String action, TickAction req) {
        requireReviewer(me);
        BusinessAccount b = accounts.findById(businessId).orElseThrow(() -> ApiException.notFound("Business account"));
        Instant now = clock.instant();
        String before = b.getTickStatus();
        switch (action) {
            case "suspend" -> {
                if (!"VERIFIED".equals(before) && !"PENDING".equals(before)) throw ApiException.invalidState("Only verified or pending businesses can be suspended.");
                b.setTick("SUSPENDED", null, null, now);
            }
            case "reinstate" -> {
                if (!isAdminReviewer(me.userId())) throw ApiException.forbidden("Only verification administrators can reinstate a tick.");
                if (!"SUSPENDED".equals(before)) throw ApiException.invalidState("Only a suspended tick can be reinstated.");
                boolean wasApproved = requests.findFirstByBusinessAccountIdAndStatusOrderByDecidedAtDesc(b.getId(), "APPROVED").isPresent();
                boolean stillValid = b.getTickExpiresAt() != null && b.getTickExpiresAt().isAfter(now);
                b.setTick(wasApproved && stillValid ? "VERIFIED" : "UNVERIFIED", null, me.userId(), now);
                reports.findByBusinessAccountIdAndStatusOrderByCreatedAtDesc(b.getId(), "OPEN").forEach(x -> { x.close("DISMISSED"); reports.save(x); });
            }
            case "revoke" -> {
                if (!isAdminReviewer(me.userId())) throw ApiException.forbidden("Only verification administrators can revoke a tick.");
                if (!Set.of("VERIFIED", "SUSPENDED", "EXPIRED", "PENDING").contains(before)) throw ApiException.invalidState("There is no tick to revoke.");
                b.setTick("REVOKED", null, null, now);
                reports.findByBusinessAccountIdAndStatusOrderByCreatedAtDesc(b.getId(), "OPEN").forEach(x -> { x.close("ACTIONED"); reports.save(x); });
            }
            default -> throw ApiException.notFound("Action");
        }
        b.setUpdatedAt(now);
        accounts.save(b);
        record(b, null, me.userId(), action.toUpperCase(Locale.ROOT), before, b.getTickStatus(), req.reason(), now);
        audit.recordOrg(b.getOrgId(), me.userId(), me.deviceId(), "BUSINESS_TICK_" + action.toUpperCase(Locale.ROOT), "business_account", businessId.toString(), "SUCCESS", req.reason());
        notifyOwners(b, action);
        return tick(b, now);
    }

    @Transactional(readOnly = true)
    public List<HistoryEntry> history(AuthenticatedUser me, UUID businessId) {
        requireReviewer(me);
        return historyOf(businessId);
    }

    // ================================================================ app users: reports

    /**
     * Any app user who chatted with or found a business can report it. Reaching the threshold of distinct reporters within
     * the window suspends the tick automatically (the business stops answering) until a reviewer looks at it.
     */
    @Transactional
    public ReportView report(AuthenticatedUser me, UUID businessUserId, ReportBusiness req) {
        rateLimiter.check("biz-report:" + me.userId(), 10, Duration.ofDays(1));
        BusinessAccount b = accounts.findByUserId(businessUserId).orElseThrow(() -> ApiException.notFound("Business"));
        Instant now = clock.instant();
        if (members.findByOrgIdAndUserId(b.getOrgId(), me.userId()).filter(OrgMember::isActive).isPresent()) throw ApiException.badRequest("You can't report your own organization's business.");
        if (reports.existsByBusinessAccountIdAndReporterIdAndStatus(b.getId(), me.userId(), "OPEN")) throw ApiException.conflict("You already reported this business. ExiWave will look into it.");
        TrustRecords.Report r = reports.save(new TrustRecords.Report(b.getId(), me.userId(), req.reason(), blankToNull(req.note()), now));
        audit.record(me.userId(), me.deviceId(), "BUSINESS_REPORTED", "business_account", b.getId().toString(), "SUCCESS", req.reason());
        metrics.counter("exiwave.connect.trust.reports", "reason", req.reason()).increment();
        long recent = reports.countByBusinessAccountIdAndStatusAndCreatedAtAfter(b.getId(), "OPEN", now.minus(trust.reportWindow()));
        if (recent >= trust.reportThreshold() && ("VERIFIED".equals(b.getTickStatus()) || "PENDING".equals(b.getTickStatus()))) {
            String before = b.getTickStatus();
            b.setTick("SUSPENDED", null, null, now).setUpdatedAt(now);
            accounts.save(b);
            record(b, null, null, "AUTO_SUSPENDED", before, "SUSPENDED", recent + " customer reports in " + trust.reportWindow().toDays() + " days", now);
            audit.recordOrg(b.getOrgId(), null, null, "BUSINESS_TICK_AUTO_SUSPENDED", "business_account", b.getId().toString(), "SUCCESS", recent + " reports");
            notifyOwners(b, "suspended");
            for (UUID reviewer : reviewerIds()) events.publishEvent(new DomainEvents.PushRequested(reviewer, null, "business.trust",
                    "biz:" + b.getId() + ":auto-suspended:" + now.toEpochMilli(), Map.of("businessAccountId", b.getId().toString(), "event", "auto-suspended"), false, false));
        }
        return new ReportView(r.getId(), r.getReason(), r.getNote(), r.getCreatedAt());
    }

    // ================================================================ expiry

    @Scheduled(fixedDelayString = "PT1H", initialDelayString = "PT7M")
    public void expiryJob() {
        try { sweepExpiry(200); } catch (RuntimeException e) { org.slf4j.LoggerFactory.getLogger(getClass()).warn("business tick expiry sweep failed: {}", e.getClass().getSimpleName()); }
    }

    @Transactional
    public int sweepExpiry(int batch) {
        Instant now = clock.instant();
        int n = 0;
        for (BusinessAccount b : accounts.tickExpired(now, PageRequest.of(0, batch))) {
            b.setTick("EXPIRED", null, null, now).setUpdatedAt(now);
            accounts.save(b);
            record(b, null, null, "EXPIRED", "VERIFIED", "EXPIRED", null, now);
            notifyOwners(b, "tick-expired");
            n++;
        }
        return n;
    }

    // ================================================================ helpers

    public TickView tick(BusinessAccount b, Instant now) {
        String status = "VERIFIED".equals(b.getTickStatus()) && !b.tickActive(now) ? "EXPIRED" : b.getTickStatus();
        return new TickView(status, b.tickActive(now), b.getCategory() == null ? null : b.getCategory().name(), b.getCategory() == null ? null : label(b.getCategory()), b.getTickExpiresAt());
    }

    public static String label(Industry c) {
        return switch (c) {
            case RETAIL -> "Retail & shopping"; case RECRUITMENT -> "Jobs & recruitment"; case EDUCATION -> "Education"; case CORPORATE -> "Corporate";
            case REAL_ESTATE -> "Real estate"; case AUTOMOTIVE -> "Automotive"; case LOGISTICS -> "Logistics & delivery"; case HEALTHCARE -> "Healthcare";
            case BANKING -> "Banking & finance"; case GOVERNMENT -> "Government"; case OTHER -> "Business";
        };
    }

    static Industry parseCategory(String raw) {
        if (raw == null || raw.isBlank()) throw ApiException.badRequest("Choose the business's category.");
        try { return Industry.valueOf(raw.trim().toUpperCase(Locale.ROOT)); }
        catch (IllegalArgumentException e) { throw ApiException.badRequest("Unknown category."); }
    }

    static VerificationPolicy.Sector sectorFor(Industry c) {
        return switch (c) { case GOVERNMENT -> VerificationPolicy.Sector.GOVERNMENT; case EDUCATION -> VerificationPolicy.Sector.EDUCATION; default -> VerificationPolicy.Sector.BUSINESS; };
    }

    /** The "no domain email" route: personal mailbox, a category that allows it, and a valid GSTIN (see FraudChecks.noDomainRouteAllowed). */
    static boolean noDomainRoute(BusinessVerificationRequest r) {
        Industry c = Industry.valueOf(r.getCategory());
        return FraudChecks.noDomainRouteAllowed(c)
                && WorkEmailPolicy.check(r.getContactEmail(), sectorFor(c)).filter(p -> p == WorkEmailPolicy.Problem.PERSONAL_MAILBOX).isPresent()
                && "GSTIN".equals(r.getRegistrationType()) && r.getRegistrationNumber() != null
                && FraudChecks.registrationProblem("GSTIN", r.getRegistrationNumber()).isEmpty();
    }

    static int documentsNeeded(BusinessVerificationRequest r) {
        int base = FraudChecks.minDocuments(Industry.valueOf(r.getCategory()));
        return noDomainRoute(r) ? Math.max(base, FraudChecks.NO_DOMAIN_DOCUMENTS) : base;
    }

    private static String emailMessage(WorkEmailPolicy.Problem p, Industry c) {
        return switch (p) {
            case NOT_GOVERNMENT -> "Government businesses need an official government email (for example name@department.gov.in or name@nic.in).";
            case NOT_EDUCATION -> "Education businesses need an official institution email (for example name@college.ac.in or name@university.edu).";
            case PERSONAL_MAILBOX -> "Use your official work email. Personal addresses like Gmail, Yahoo or Outlook can't verify a business.";
            default -> WorkEmailPolicy.message(p);
        };
    }

    private void blockIfHeld(BusinessAccount b) {
        if ("SUSPENDED".equals(b.getTickStatus()) || "REVOKED".equals(b.getTickStatus())) throw ApiException.invalidState("Verification for this business is on hold. Contact ExiWave support.");
    }

    private BusinessAccount business(OrgContext ctx, UUID id) {
        return accounts.findByIdAndOrgId(id, ctx.orgId()).orElseThrow(() -> ApiException.notFound("Business account"));
    }

    private BusinessVerificationRequest ownRequest(OrgContext ctx, UUID requestId) {
        return requests.findById(requestId).filter(r -> r.getOrgId().equals(ctx.orgId())).orElseThrow(() -> ApiException.notFound("Request"));
    }

    private BusinessVerificationRequest request(UUID id) { return requests.findById(id).orElseThrow(() -> ApiException.notFound("Request")); }

    private String emailHash(String normalized) { return WorkEmailPolicy.keyed(props.security().hashPepper(), "business:" + normalized); }

    private String codeHash(UUID businessId, String code) { return Hashing.hmacSha256Hex(props.security().hashPepper(), "business-email-code:" + businessId + ":" + code); }

    private List<EvidenceView> documents(UUID requestId) {
        return evidence.metaFor(requestId).stream().map(m -> new EvidenceView(m.id(), m.fileName(), m.contentType(), m.sizeBytes(), m.createdAt())).toList();
    }

    RequestView requestView(BusinessVerificationRequest r) {
        return new RequestView(r.getId(), r.getBusinessAccountId(), r.getStatus(), r.getCategory(), r.getLegalName(), r.getRegistrationType(),
                r.getRegistrationNumber(), r.getContactEmail(), r.getWebsite(), r.getAddress(), r.getApplicantNote(), r.getInfoRequest(),
                r.getApplicantResponse(), r.getDecisionReason() == null ? null : r.getDecisionReason().replaceAll(" \\[reviewed by .*]$", ""),
                r.getCreatedAt(), r.getSubmittedAt(), r.getDecidedAt(), documents(r.getId()), documentsNeeded(r));
    }

    private List<HistoryEntry> historyOf(UUID businessId) {
        return history.findByBusinessAccountIdOrderByCreatedAtDesc(businessId).stream()
                .map(e -> new HistoryEntry(e.getAction(), e.getFromStatus(), e.getToStatus(), e.getReason(), e.getActorId(), e.getCreatedAt())).toList();
    }

    void record(BusinessAccount b, BusinessVerificationRequest r, UUID actor, String action, String from, String to, String reason, Instant now) {
        history.save(new TrustRecords.Event(b.getId(), r == null ? null : r.getId(), actor, action, from, to, reason, now));
    }

    private Set<UUID> reviewerIds() {
        Set<UUID> ids = new LinkedHashSet<>();
        reviewerRoles.findByRoleIn(List.of("VERIFICATION_REVIEWER", "VERIFICATION_ADMIN")).forEach(r -> ids.add(r.getUserId()));
        return ids;
    }

    private void notifyReviewers(BusinessVerificationRequest r, String event) {
        for (UUID id : reviewerIds()) {
            if (id.equals(r.getApplicantId())) continue;
            events.publishEvent(new DomainEvents.PushRequested(id, null, "business.trust", "biz-req:" + r.getId() + ":" + event + ":" + r.getUpdatedAt().toEpochMilli(),
                    Map.of("requestId", r.getId().toString(), "event", event), false, false));
        }
    }

    /** Owners and admins of the organization hear about decisions on their business. */
    void notifyOwners(BusinessAccount b, String event) {
        Set<UUID> ids = new LinkedHashSet<>();
        members.findByOrgIdAndStatusAndRole(b.getOrgId(), MemberStatus.ACTIVE, OrgRole.ORG_OWNER).forEach(m -> ids.add(m.getUserId()));
        members.findByOrgIdAndStatusAndRole(b.getOrgId(), MemberStatus.ACTIVE, OrgRole.ORG_ADMIN).forEach(m -> ids.add(m.getUserId()));
        long t = clock.instant().toEpochMilli();
        for (UUID id : ids) events.publishEvent(new DomainEvents.PushRequested(id, null, "business.trust", "biz:" + b.getId() + ":" + event + ":" + t + ":" + id,
                Map.of("businessAccountId", b.getId().toString(), "orgId", b.getOrgId().toString(), "event", event), false, false));
    }

    private static String blankToNull(String s) { return s == null || s.isBlank() ? null : s.trim(); }

    static String sanitizeFileName(String name, String type) {
        String ext = switch (type) { case "application/pdf" -> ".pdf"; case "image/png" -> ".png"; default -> ".jpg"; };
        String base = name == null ? "" : name.replaceAll("[^A-Za-z0-9 ._()-]", "_").trim();
        if (base.isEmpty()) base = "document";
        if (base.length() > 120) base = base.substring(0, 120);
        return base.toLowerCase(Locale.ROOT).endsWith(ext) ? base : base + ext;
    }
}
