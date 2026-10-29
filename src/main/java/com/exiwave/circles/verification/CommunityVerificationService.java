package com.exiwave.circles.verification;

import com.exiwave.circles.Circle;
import com.exiwave.circles.CircleMember;
import com.exiwave.circles.CircleRepositories;
import com.exiwave.circles.verification.VerificationDtos.*;
import com.exiwave.circles.verification.VerificationPolicy.Level;
import com.exiwave.circles.verification.VerificationPolicy.Role;
import com.exiwave.circles.verification.VerificationPolicy.Sector;
import com.exiwave.common.api.PageResponse;
import com.exiwave.common.audit.AuditService;
import com.exiwave.common.crypto.Hashing;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import com.exiwave.common.events.DomainEvents;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.identity.DeviceRepository;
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
 * Community verification: requests by a community's managers, decisions by platform reviewers.
 *
 * Every state change is decided here on the server — the app can never set a status, a level, a reviewer
 * or a timestamp. Each change is written to the community's verification history and the audit log, in
 * the same transaction as the change itself. Evidence bytes are only ever returned to the applicant's
 * community managers and to reviewers.
 */
@Service
public class CommunityVerificationService {
    static final Duration RESUBMIT_COOLDOWN = Duration.ofHours(24);
    static final int MAX_REQUESTS_PER_30_DAYS = 5;
    static final int DEFAULT_VALID_DAYS = 365;
    static final Duration EXPIRY_WARNING = Duration.ofDays(30);
    private static final List<String> OPEN = List.of("DRAFT", "PENDING", "NEEDS_INFO");

    private final CircleRepositories.Circles circles;
    private final CircleRepositories.Members members;
    private final VerificationRepositories.Requests requests;
    private final VerificationRepositories.Evidence evidence;
    private final VerificationRepositories.Events history;
    private final VerificationRepositories.Roles roles;
    private final UserService users;
    private final DeviceRepository devices;
    private final AuditService audit;
    private final ApplicationEventPublisher events;
    private final RateLimiter rateLimiter;
    private final MeterRegistry metrics;
    private final Clock clock;
    private final EmailCheckRepository emailChecks;
    private final com.exiwave.common.config.ExiWaveProperties props;

    public CommunityVerificationService(CircleRepositories.Circles circles, CircleRepositories.Members members,
                                        VerificationRepositories.Requests requests, VerificationRepositories.Evidence evidence,
                                        VerificationRepositories.Events history, VerificationRepositories.Roles roles, UserService users,
                                        DeviceRepository devices, AuditService audit, ApplicationEventPublisher events, RateLimiter rateLimiter,
                                        MeterRegistry metrics, Clock clock, EmailCheckRepository emailChecks, com.exiwave.common.config.ExiWaveProperties props) {
        this.emailChecks = emailChecks; this.props = props;
        this.circles = circles; this.members = members; this.requests = requests; this.evidence = evidence; this.history = history;
        this.roles = roles; this.users = users; this.devices = devices; this.audit = audit; this.events = events;
        this.rateLimiter = rateLimiter; this.metrics = metrics; this.clock = clock;
    }

    // ================================================================ roles

    @Transactional(readOnly = true)
    public Set<Role> rolesOf(UUID userId) {
        Set<Role> out = EnumSet.noneOf(Role.class);
        for (PlatformRole r : roles.findByUserId(userId)) out.add(Role.valueOf(r.getRole()));
        if (out.contains(Role.VERIFICATION_ADMIN)) out.add(Role.VERIFICATION_REVIEWER);
        return out;
    }

    @Transactional(readOnly = true)
    public RolesView myRoles(AuthenticatedUser me) {
        Set<Role> r = rolesOf(me.userId());
        return new RolesView(r.stream().map(Enum::name).sorted().toList(), r.contains(Role.VERIFICATION_REVIEWER), r.contains(Role.VERIFICATION_ADMIN));
    }

    /** Operator-only (internal API): grant or remove a reviewer role. */
    @Transactional
    public void setRole(GrantRole req) {
        if (!users.existsActive(req.userId())) throw ApiException.notFound("User");
        PlatformRole.Key key = new PlatformRole.Key(req.userId(), req.role());
        if (req.grant()) { if (!roles.existsById(key)) roles.save(new PlatformRole(req.userId(), req.role(), clock.instant(), req.note())); }
        else roles.deleteById(key);
        audit.record(null, null, req.grant() ? "PLATFORM_ROLE_GRANTED" : "PLATFORM_ROLE_REMOVED", "user", req.userId().toString(), "SUCCESS", req.role());
    }

    private Set<Role> requireReviewer(AuthenticatedUser me) {
        Set<Role> r = rolesOf(me.userId());
        if (!r.contains(Role.VERIFICATION_REVIEWER)) {
            audit.denied(me.userId(), me.deviceId(), "VERIFICATION_REVIEW", "user", me.userId().toString(), "NOT_A_REVIEWER");
            throw ApiException.forbidden("Only verification reviewers can do that.");
        }
        return r;
    }

    private void requireAdmin(AuthenticatedUser me, Set<Role> r) {
        if (!r.contains(Role.VERIFICATION_ADMIN)) {
            audit.denied(me.userId(), me.deviceId(), "VERIFICATION_ADMIN_ACTION", "user", me.userId().toString(), "NOT_AN_ADMIN");
            throw ApiException.forbidden("Only verification administrators can do that.");
        }
    }

    // ================================================================ community side

    @Transactional(readOnly = true)
    public CommunityVerification community(AuthenticatedUser me, UUID circleId) {
        Circle c = activeCircle(circleId);
        CircleMember m = members.findByCircleIdAndUserId(circleId, me.userId())
                .filter(x -> x.isActive() || "INVITED".equals(x.getState())).orElseThrow(() -> ApiException.notFound("Circle"));
        Instant now = clock.instant();
        boolean manage = m.isActive() && m.canModerate();
        RequestView latest = null;
        String cannot = null;
        if (manage) {
            latest = requests.findFirstByCircleIdOrderByCreatedAtDesc(circleId).map(this::requestView).orElse(null);
            cannot = cannotRequestReason(c, now);
        }
        WorkEmailView work = manage && c.getSector() != null
                ? verifiedWorkEmail(c, now).map(e -> new WorkEmailView(e.getEmailDomain(), e.getOrgName(), e.getVerifiedAt())).orElse(null) : null;
        return new CommunityVerification(BadgeView.of(c, now), manage, latest, manage && cannot == null, manage ? cannot : null, work);
    }

    /** The latest official work email proven for this community (for its current sector), if still fresh. */
    Optional<EmailCheck> verifiedWorkEmail(Circle c, Instant now) {
        return emailChecks.findFirstByCircleIdAndSectorAndVerifiedAtAfterOrderByVerifiedAtDesc(c.getId(), c.getSector(), now.minus(WorkEmailVerificationService.PROOF_VALID));
    }

    /** Is this exact address (the request's contact email) a proven official mailbox for the community? */
    Optional<EmailCheck> provenAddress(Circle c, String email, Instant now) {
        if (email == null || email.isBlank() || c.getSector() == null) return Optional.empty();
        String hash = WorkEmailPolicy.keyed(props.security().hashPepper(), WorkEmailPolicy.normalize(email));
        return emailChecks.findFirstByCircleIdAndSectorAndEmailHashAndVerifiedAtAfterOrderByVerifiedAtDesc(c.getId(), c.getSector(), hash,
                now.minus(WorkEmailVerificationService.PROOF_VALID));
    }

    private String cannotRequestReason(Circle c, Instant now) {
        if (c.getSector() == null) return "Choose the community's sector first.";
        if (requests.findFirstByCircleIdAndStatusIn(c.getId(), OPEN).isPresent()) return "A verification request is already open.";
        if ("SUSPENDED".equals(c.getVerificationStatus())) return "Verification is suspended. Contact ExiWave support.";
        if (requests.countByCircleIdAndCreatedAtAfter(c.getId(), now.minus(Duration.ofDays(30))) >= MAX_REQUESTS_PER_30_DAYS) return "Too many requests this month. Try again later.";
        Optional<VerificationRequest> last = requests.findFirstByCircleIdOrderByCreatedAtDesc(c.getId());
        if (last.isPresent() && "REJECTED".equals(last.get().getStatus()) && last.get().getDecidedAt() != null
                && last.get().getDecidedAt().plus(RESUBMIT_COOLDOWN).isAfter(now)) return "You can apply again 24 hours after a rejection.";
        return null;
    }

    @Transactional
    public RequestView start(AuthenticatedUser me, UUID circleId, CreateRequest req) {
        rateLimiter.check("verify:start:" + me.userId(), 10, Duration.ofHours(1));
        Circle c = activeCircle(circleId);
        requireManager(circleId, me);
        Instant now = clock.instant();
        String why = cannotRequestReason(c, now);
        if (why != null) throw why.startsWith("A verification request") ? ApiException.conflict(why) : ApiException.badRequest(why);
        Level level = Level.valueOf(req.requestedLevel());
        Sector sector = Sector.valueOf(c.getSector());
        if (level == Level.OFFICIAL_AUTHORIZATION && !sector.allowsOfficial())
            throw ApiException.badRequest("Official authorization is only available for government and education communities.");
        VerificationRequest r = new VerificationRequest(circleId, me.userId(), sector.name(), level.name(), req.orgName().trim(), req.orgType().trim(),
                req.relationship().trim(), blankToNull(req.contactEmail()), blankToNull(req.contactPhone()), blankToNull(req.website()),
                blankToNull(req.note()), now);
        try { requests.saveAndFlush(r); }
        catch (org.springframework.dao.DataIntegrityViolationException dup) { throw ApiException.conflict("A verification request is already open."); }
        record(c, r, me.userId(), "REQUEST_CREATED", null, null, level.name(), null, now);
        audit.success(me.userId(), me.deviceId(), "VERIFICATION_REQUEST_CREATED", "circle", circleId.toString());
        return requestView(r);
    }

    @Transactional
    public RequestView addEvidence(AuthenticatedUser me, UUID requestId, String fileName, String contentType, byte[] data) {
        rateLimiter.check("verify:evidence:" + me.userId(), 30, Duration.ofHours(1));
        VerificationRequest r = request(requestId);
        requireManager(r.getCircleId(), me);
        if (!Set.of("DRAFT", "NEEDS_INFO").contains(r.getStatus())) throw ApiException.invalidState("Documents can only be added before submitting or when more information was requested.");
        String type = contentType == null ? "" : contentType.split(";")[0].trim().toLowerCase(Locale.ROOT);
        if (!VerificationPolicy.EVIDENCE_TYPES.contains(type)) throw new ApiException(ErrorCode.UNSUPPORTED_MEDIA_TYPE, "Upload a PDF, JPEG or PNG file.");
        if (data.length == 0) throw ApiException.badRequest("The file is empty.");
        if (data.length > VerificationPolicy.MAX_EVIDENCE_BYTES) throw new ApiException(ErrorCode.PAYLOAD_TOO_LARGE, "Each document must be 5 MB or smaller.");
        if (!VerificationPolicy.bytesMatchType(type, data)) throw new ApiException(ErrorCode.UNSUPPORTED_MEDIA_TYPE, "The file's contents don't match its type.");
        if (evidence.countByRequestId(requestId) >= VerificationPolicy.MAX_EVIDENCE_FILES) throw ApiException.badRequest("You can attach up to 5 documents.");
        String name = sanitizeFileName(fileName, type);
        evidence.save(new VerificationEvidence(requestId, name, type, data, Hashing.sha256Hex(data), me.userId(), clock.instant()));
        audit.success(me.userId(), me.deviceId(), "VERIFICATION_EVIDENCE_ADDED", "verification_request", requestId.toString());
        return requestView(r);
    }

    @Transactional
    public RequestView removeEvidence(AuthenticatedUser me, UUID requestId, UUID evidenceId) {
        VerificationRequest r = request(requestId);
        requireManager(r.getCircleId(), me);
        if (!"DRAFT".equals(r.getStatus())) throw ApiException.invalidState("Submitted documents can't be removed.");
        VerificationEvidence e = evidence.findByIdAndRequestId(evidenceId, requestId).orElseThrow(() -> ApiException.notFound("Document"));
        evidence.delete(e);
        return requestView(r);
    }

    @Transactional
    public RequestView submit(AuthenticatedUser me, UUID requestId) {
        VerificationRequest r = request(requestId);
        Circle c = activeCircle(r.getCircleId());
        requireManager(r.getCircleId(), me);
        if (!"DRAFT".equals(r.getStatus())) throw ApiException.invalidState("This request was already submitted.");
        if (!r.getSector().equals(c.getSector())) throw ApiException.invalidState("The community's sector changed. Start a new request.");
        List<String> problems = VerificationPolicy.submissionProblems(Sector.valueOf(r.getSector()), Level.valueOf(r.getRequestedLevel()),
                (int) evidence.countByRequestId(requestId), r.getContactEmail(), r.getContactPhone());
        if (!problems.isEmpty()) throw ApiException.badRequest(String.join(" ", problems));
        Instant now = clock.instant();
        // Every request is backed by an official work email the applicant proved with an emailed code.
        if (r.getContactEmail() == null || r.getContactEmail().isBlank()) throw ApiException.badRequest("Add your official work email as the contact email.");
        WorkEmailPolicy.check(r.getContactEmail(), Sector.valueOf(r.getSector())).ifPresent(pr -> { throw ApiException.badRequest(WorkEmailPolicy.message(pr)); });
        if (provenAddress(c, r.getContactEmail(), now).isEmpty())
            throw ApiException.badRequest("Verify your official work email first — we'll email a 6-digit code to " + WorkEmailPolicy.mask(WorkEmailPolicy.normalize(r.getContactEmail())) + ".");
        String before = c.getVerificationStatus();
        r.submit(now);
        c.markVerificationPending();
        requests.save(r); circles.save(c);
        record(c, r, me.userId(), "SUBMITTED", before, c.getVerificationStatus(), r.getRequestedLevel(), null, now);
        audit.success(me.userId(), me.deviceId(), "VERIFICATION_REQUEST_SUBMITTED", "circle", c.getId().toString());
        metrics.counter("exiwave.verification.requests", "sector", r.getSector(), "level", r.getRequestedLevel()).increment();
        notifyApplicant(r, "submitted");
        notifyReviewers(r, "submitted");
        membersChanged(c, me.userId());
        return requestView(r);
    }

    @Transactional
    public RequestView respond(AuthenticatedUser me, UUID requestId, RespondRequest req) {
        VerificationRequest r = request(requestId);
        requireManager(r.getCircleId(), me);
        if (!"NEEDS_INFO".equals(r.getStatus())) throw ApiException.invalidState("No information was requested.");
        Instant now = clock.instant();
        r.respond(req.message().trim(), now);
        requests.save(r);
        record(activeCircle(r.getCircleId()), r, me.userId(), "INFO_PROVIDED", null, null, null, null, now);
        notifyReviewers(r, "info-provided");
        return requestView(r);
    }

    @Transactional
    public RequestView withdraw(AuthenticatedUser me, UUID requestId) {
        VerificationRequest r = request(requestId);
        requireManager(r.getCircleId(), me);
        if (!r.status().open()) throw ApiException.invalidState("This request is already closed.");
        Instant now = clock.instant();
        Circle c = activeCircle(r.getCircleId());
        String before = c.getVerificationStatus();
        r.withdraw(now);
        c.markVerificationNotPending("UNVERIFIED");
        requests.save(r); circles.save(c);
        record(c, r, me.userId(), "WITHDRAWN", before, c.getVerificationStatus(), null, null, now);
        audit.success(me.userId(), me.deviceId(), "VERIFICATION_REQUEST_WITHDRAWN", "circle", c.getId().toString());
        return requestView(r);
    }

    /** Evidence download: the community's managers (for their own request) or a reviewer. Nobody else. */
    @Transactional(readOnly = true)
    public VerificationEvidence evidenceFor(AuthenticatedUser me, UUID requestId, UUID evidenceId) {
        VerificationRequest r = request(requestId);
        boolean manager = members.findByCircleIdAndUserId(r.getCircleId(), me.userId()).filter(m -> m.isActive() && m.canModerate()).isPresent();
        if (!manager && !rolesOf(me.userId()).contains(Role.VERIFICATION_REVIEWER)) {
            audit.denied(me.userId(), me.deviceId(), "VERIFICATION_EVIDENCE_READ", "verification_request", requestId.toString(), "NOT_ALLOWED");
            throw ApiException.notFound("Document");
        }
        VerificationEvidence e = evidence.findByIdAndRequestId(evidenceId, requestId).orElseThrow(() -> ApiException.notFound("Document"));
        audit.success(me.userId(), me.deviceId(), "VERIFICATION_EVIDENCE_READ", "verification_request", requestId.toString());
        return e;
    }

    // ================================================================ reviewer side

    @Transactional(readOnly = true)
    public Summary summary(AuthenticatedUser me) {
        requireReviewer(me);
        Map<String, Long> bySector = new LinkedHashMap<>();
        for (String s : List.of("GOVERNMENT", "JOBS", "EDUCATION", "BUSINESS", "UNCLASSIFIED")) bySector.put(s, 0L);
        long total = 0;
        for (Object[] row : circles.countBySector()) { long n = ((Number) row[1]).longValue(); bySector.put((String) row[0], n); total += n; }
        Map<String, Long> byStatus = new HashMap<>();
        for (Object[] row : circles.countByVerificationStatus()) byStatus.put((String) row[0], ((Number) row[1]).longValue());
        return new Summary(total, bySector, byStatus.getOrDefault("UNVERIFIED", 0L) + byStatus.getOrDefault("PENDING", 0L) + byStatus.getOrDefault("REJECTED", 0L),
                requests.countByStatus("PENDING"), requests.countByStatus("NEEDS_INFO"), byStatus.getOrDefault("VERIFIED", 0L),
                requests.countByStatus("REJECTED"), byStatus.getOrDefault("SUSPENDED", 0L), byStatus.getOrDefault("REVOKED", 0L), byStatus.getOrDefault("EXPIRED", 0L));
    }

    @Transactional(readOnly = true)
    public PageResponse<ReviewQueueItem> queue(AuthenticatedUser me, String status, String sector, Instant from, Instant to, String q, int page, int size) {
        requireReviewer(me);
        if (status != null && !Set.of("PENDING", "NEEDS_INFO", "APPROVED", "REJECTED", "WITHDRAWN").contains(status)) throw ApiException.badRequest("Unknown status.");
        if (sector != null) VerificationPolicy.Sector.parse(sector);
        var p = requests.queue(status, sector, from, to, q == null || q.isBlank() ? null : q.trim(), PageRequest.of(page, Math.min(Math.max(size, 1), 100)));
        return PageResponse.from(p, r -> {
            Circle c = circles.findById(r.getCircleId()).orElse(null);
            return new ReviewQueueItem(r.getId(), r.getCircleId(), c == null ? "" : c.getName(), r.getStatus(), r.getSector(), r.getRequestedLevel(),
                    r.getOrgName(), r.getOrgType(), r.getSubmittedAt(), (int) evidence.countByRequestId(r.getId()));
        });
    }

    @Transactional(readOnly = true)
    public ReviewDetail detail(AuthenticatedUser me, UUID requestId) {
        Set<Role> rs = requireReviewer(me);
        VerificationRequest r = request(requestId);
        Circle c = circles.findById(r.getCircleId()).orElseThrow(() -> ApiException.notFound("Circle"));
        var applicant = users.publicProfiles(List.of(r.getApplicantId())).get(r.getApplicantId());
        Optional<EmailCheck> proven = r.getSector().equals(c.getSector()) ? provenAddress(c, r.getContactEmail(), clock.instant()) : Optional.empty();
        return new ReviewDetail(r.getId(), c.getId(), c.getName(), c.getDescription(), members.countByCircleIdAndState(c.getId(), "ACTIVE"),
                r.getApplicantId(), applicant == null ? "" : applicant.displayName(), r.getStatus(), r.getSector(), r.getRequestedLevel(),
                r.getOrgName(), r.getOrgType(), r.getApplicantRelationship(), r.getContactEmail(), r.getContactPhone(), r.getWebsite(),
                r.getApplicantNote(), r.getDeclarationAt(), r.getInfoRequest(), r.getApplicantResponse(), r.getApprovedLevel(),
                r.getDecisionReason(), r.getReviewerNotes(), r.getReviewerId(), r.getSubmittedAt(), r.getDecidedAt(),
                evidence.metaFor(r.getId()).stream().map(EvidenceView::of).toList(), BadgeView.of(c, clock.instant()),
                historyOf(c.getId()), rs.contains(Role.VERIFICATION_ADMIN) && Sector.valueOf(r.getSector()).allowsOfficial(),
                proven.isPresent(), proven.map(EmailCheck::getVerifiedAt).orElse(null));
    }

    @Transactional
    public ReviewDetail approve(AuthenticatedUser me, UUID requestId, ApproveRequest req) {
        Set<Role> rs = requireReviewer(me);
        VerificationRequest r = request(requestId);
        requireNotOwnCommunity(me, r);
        if (!"PENDING".equals(r.getStatus())) throw ApiException.invalidState("Only pending requests can be approved.");
        Circle c = activeCircle(r.getCircleId());
        if (!r.getSector().equals(c.getSector())) throw ApiException.invalidState("The community's sector changed since this request. Ask for more information or reject it.");
        if ("SUSPENDED".equals(c.getVerificationStatus())) throw ApiException.invalidState("This community's verification is suspended. Reinstate or revoke it first.");
        Level granted = Level.valueOf(req.level());
        if (!VerificationPolicy.canApprove(rs, Sector.valueOf(r.getSector()), Level.valueOf(r.getRequestedLevel()), granted)) {
            audit.denied(me.userId(), me.deviceId(), "VERIFICATION_APPROVE", "verification_request", requestId.toString(), "LEVEL_NOT_ALLOWED");
            throw ApiException.forbidden(granted == Level.OFFICIAL_AUTHORIZATION
                    ? "Official authorization needs a verification administrator and a government or education community."
                    : "You can't approve a higher level than was requested.");
        }
        if (granted.ordinal() >= Level.ORGANIZATION_IDENTITY.ordinal() && evidence.countByRequestId(requestId) < VerificationPolicy.minEvidence(granted))
            throw ApiException.badRequest("Not enough supporting documents for this level.");
        Instant now = clock.instant();
        String before = c.getVerificationStatus();
        String orgName = req.orgName() == null || req.orgName().isBlank() ? r.getOrgName() : req.orgName().trim();
        int days = req.validDays() == null ? DEFAULT_VALID_DAYS : req.validDays();
        r.approve(me.userId(), granted.name(), req.reason().trim(), blankToNull(req.notes()), now);
        c.grantVerification(granted.name(), orgName, me.userId(), now, now.plus(Duration.ofDays(days)));
        requests.save(r); circles.save(c);
        record(c, r, me.userId(), "APPROVED", before, "VERIFIED", granted.name(), req.reason(), now);
        audit.success(me.userId(), me.deviceId(), "VERIFICATION_APPROVED", "circle", c.getId().toString());
        metrics.counter("exiwave.verification.decisions", "outcome", "approved", "level", granted.name()).increment();
        notifyApplicant(r, "approved");
        membersChanged(c, me.userId());
        return detail(me, requestId);
    }

    @Transactional
    public ReviewDetail reject(AuthenticatedUser me, UUID requestId, DecisionRequest req) {
        requireReviewer(me);
        VerificationRequest r = request(requestId);
        requireNotOwnCommunity(me, r);
        if (!Set.of("PENDING", "NEEDS_INFO").contains(r.getStatus())) throw ApiException.invalidState("Only open requests can be rejected.");
        Circle c = activeCircle(r.getCircleId());
        Instant now = clock.instant();
        String before = c.getVerificationStatus();
        r.reject(me.userId(), req.reason().trim(), blankToNull(req.notes()), now);
        // An already-verified community asking for a higher level keeps its current verification.
        if ("PENDING".equals(before)) c.setVerificationStatus("REJECTED", now);
        requests.save(r); circles.save(c);
        record(c, r, me.userId(), "REJECTED", before, c.getVerificationStatus(), null, req.reason(), now);
        audit.success(me.userId(), me.deviceId(), "VERIFICATION_REJECTED", "circle", c.getId().toString());
        metrics.counter("exiwave.verification.decisions", "outcome", "rejected", "level", r.getRequestedLevel()).increment();
        notifyApplicant(r, "rejected");
        membersChanged(c, me.userId());
        return detail(me, requestId);
    }

    @Transactional
    public ReviewDetail requestInfo(AuthenticatedUser me, UUID requestId, InfoRequest req) {
        requireReviewer(me);
        VerificationRequest r = request(requestId);
        requireNotOwnCommunity(me, r);
        if (!"PENDING".equals(r.getStatus())) throw ApiException.invalidState("Only pending requests can ask for more information.");
        Instant now = clock.instant();
        r.needInfo(me.userId(), req.message().trim(), blankToNull(req.notes()), now);
        requests.save(r);
        record(activeCircle(r.getCircleId()), r, me.userId(), "INFO_REQUESTED", null, null, null, req.message(), now);
        audit.success(me.userId(), me.deviceId(), "VERIFICATION_INFO_REQUESTED", "verification_request", requestId.toString());
        notifyApplicant(r, "info-requested");
        return detail(me, requestId);
    }

    /** Suspend (reversible): any reviewer. Reinstate and revoke: administrators only. Reconfirm after a sector change: reviewers. */
    @Transactional
    public BadgeView communityAction(AuthenticatedUser me, UUID circleId, String action, CommunityAction req) {
        Set<Role> rs = requireReviewer(me);
        Circle c = activeCircle(circleId);
        Instant now = clock.instant();
        String before = c.getVerificationStatus();
        String eventAction;
        switch (action) {
            case "suspend" -> {
                if (!"VERIFIED".equals(before)) throw ApiException.invalidState("Only verified communities can be suspended.");
                c.setVerificationStatus("SUSPENDED", now); eventAction = "SUSPENDED";
            }
            case "reinstate" -> {
                requireAdmin(me, rs);
                if (!"SUSPENDED".equals(before)) throw ApiException.invalidState("Only suspended verification can be reinstated.");
                c.setVerificationStatus("VERIFIED", now); eventAction = "REINSTATED";
            }
            case "revoke" -> {
                requireAdmin(me, rs);
                if (!Set.of("VERIFIED", "SUSPENDED", "EXPIRED").contains(before)) throw ApiException.invalidState("There is no verification to revoke.");
                c.setVerificationStatus("REVOKED", now); eventAction = "REVOKED";
            }
            case "reconfirm" -> {
                if (!"VERIFIED".equals(before) || !c.isVerificationReviewNeeded()) throw ApiException.invalidState("Nothing to reconfirm.");
                if (Level.OFFICIAL_AUTHORIZATION.name().equals(c.getVerificationLevel())) {
                    requireAdmin(me, rs);
                    if (c.getSector() == null || !Sector.valueOf(c.getSector()).allowsOfficial())
                        throw ApiException.invalidState("Official authorization doesn't apply to the new sector. Revoke it and ask for a new request.");
                }
                c.reconfirmSector(me.userId(), now); eventAction = "SECTOR_RECONFIRMED";
            }
            default -> throw ApiException.notFound("Action");
        }
        circles.save(c);
        record(c, null, me.userId(), eventAction, before, c.getVerificationStatus(), c.getVerificationLevel(), req.reason(), now);
        audit.success(me.userId(), me.deviceId(), "VERIFICATION_" + eventAction, "circle", circleId.toString());
        metrics.counter("exiwave.verification.actions", "action", eventAction).increment();
        notifyManagers(c, action, "verify:" + circleId + ":" + eventAction + ":" + now.toEpochMilli());
        membersChanged(c, me.userId());
        return BadgeView.of(c, now);
    }

    @Transactional(readOnly = true)
    public List<HistoryEntry> history(AuthenticatedUser me, UUID circleId) {
        requireReviewer(me);
        return historyOf(circleId);
    }

    // ================================================================ sector changes and expiry

    /** Called by CircleService when a manager changes the sector (already authorized there). */
    @Transactional
    public void onSectorChanged(Circle c, String oldSector, UUID actor, boolean reviewFlagged) {
        Instant now = clock.instant();
        record(c, null, actor, reviewFlagged ? "SECTOR_CHANGED_REVIEW" : "SECTOR_CHANGED", null, null, null,
                (oldSector == null ? "none" : oldSector) + " -> " + c.getSector(), now);
        if (reviewFlagged) {
            for (PlatformRole r : roles.findByRoleIn(List.of("VERIFICATION_REVIEWER", "VERIFICATION_ADMIN")))
                events.publishEvent(new DomainEvents.PushRequested(r.getUserId(), null, "verification.queue",
                        "verify:" + c.getId() + ":sector:" + now.toEpochMilli(), Map.of("circleId", c.getId().toString(), "event", "sector-changed"), false, false));
        }
    }

    @Scheduled(fixedDelayString = "PT1H", initialDelayString = "PT5M")
    public void expiryJob() {
        try { sweepExpiry(200); } catch (RuntimeException e) { org.slf4j.LoggerFactory.getLogger(getClass()).warn("verification expiry sweep failed: {}", e.getClass().getSimpleName()); }
    }

    @Transactional
    public int sweepExpiry(int batch) {
        Instant now = clock.instant();
        int n = 0;
        for (Circle c : circles.expiredVerified(now, PageRequest.of(0, batch))) {
            c.setVerificationStatus("EXPIRED", now);
            circles.save(c);
            record(c, null, null, "EXPIRED", "VERIFIED", "EXPIRED", c.getVerificationLevel(), null, now);
            notifyManagers(c, "expired", "verify:" + c.getId() + ":expired:" + c.getVerificationExpiresAt());
            membersChanged(c, null);
            n++;
        }
        for (Circle c : circles.expiringSoon(now, now.plus(EXPIRY_WARNING), PageRequest.of(0, batch))) {
            c.markExpiryNotified(now);
            circles.save(c);
            notifyManagers(c, "expiring", "verify:" + c.getId() + ":expiring:" + c.getVerificationExpiresAt());
            n++;
        }
        return n;
    }

    // ================================================================ helpers

    Circle activeCircle(UUID id) {
        Circle c = circles.findById(id).orElseThrow(() -> ApiException.notFound("Circle"));
        if (c.isDeleted()) throw ApiException.notFound("Circle");
        return c;
    }

    private VerificationRequest request(UUID id) { return requests.findById(id).orElseThrow(() -> ApiException.notFound("Request")); }

    /** Owners and moderators manage verification; others don't learn the community exists. */
    CircleMember requireManager(UUID circleId, AuthenticatedUser me) {
        CircleMember m = members.findByCircleIdAndUserId(circleId, me.userId()).filter(CircleMember::isActive).orElseThrow(() -> ApiException.notFound("Circle"));
        if (!m.canModerate()) {
            audit.denied(me.userId(), me.deviceId(), "VERIFICATION_MANAGE", "circle", circleId.toString(), "NOT_A_MANAGER");
            throw ApiException.forbidden("Only the community's owner or moderators can manage verification.");
        }
        return m;
    }

    /** No one reviews a request for a community they belong to (or their own request). */
    private void requireNotOwnCommunity(AuthenticatedUser me, VerificationRequest r) {
        boolean member = members.findByCircleIdAndUserId(r.getCircleId(), me.userId()).filter(m -> m.isActive() || "INVITED".equals(m.getState())).isPresent();
        if (member || r.getApplicantId().equals(me.userId())) {
            audit.denied(me.userId(), me.deviceId(), "VERIFICATION_REVIEW", "verification_request", r.getId().toString(), "CONFLICT_OF_INTEREST");
            throw ApiException.forbidden("You can't review a community you belong to.");
        }
    }

    private RequestView requestView(VerificationRequest r) {
        return RequestView.of(r, evidence.metaFor(r.getId()).stream().map(EvidenceView::of).toList());
    }

    private List<HistoryEntry> historyOf(UUID circleId) {
        return history.findByCircleIdOrderByCreatedAtDesc(circleId).stream()
                .map(e -> new HistoryEntry(e.getAction(), e.getFromStatus(), e.getToStatus(), e.getLevel(), e.getSector(), e.getReason(), e.getActorId(), e.getCreatedAt()))
                .toList();
    }

    void record(Circle c, VerificationRequest r, UUID actor, String action, String from, String to, String level, String reason, Instant now) {
        history.save(new VerificationEvent(c.getId(), r == null ? null : r.getId(), actor, action, from, to, level, c.getSector(), reason, now));
    }

    private void notifyApplicant(VerificationRequest r, String event) {
        Map<String, String> data = Map.of("circleId", r.getCircleId().toString(), "requestId", r.getId().toString(), "event", event);
        events.publishEvent(new DomainEvents.PushRequested(r.getApplicantId(), null, "circle.verification", "verify:" + r.getId() + ":" + event + ":" + r.getUpdatedAt().toEpochMilli(), data, false, false));
        devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(r.getApplicantId())
                .forEach(d -> events.publishEvent(new DomainEvents.RealtimeFrame(r.getApplicantId(), d.getId(), "circle.event",
                        Map.of("circleId", r.getCircleId().toString(), "event", "circle.verification"))));
    }

    private void notifyManagers(Circle c, String event, String dedupe) {
        Map<String, String> data = Map.of("circleId", c.getId().toString(), "event", event);
        for (CircleMember m : members.findByCircleIdAndState(c.getId(), "ACTIVE")) {
            if (!m.canModerate()) continue;
            events.publishEvent(new DomainEvents.PushRequested(m.getUserId(), null, "circle.verification", dedupe + ":" + m.getUserId(), data, false, false));
        }
    }

    private void notifyReviewers(VerificationRequest r, String event) {
        Map<String, String> data = Map.of("requestId", r.getId().toString(), "event", event);
        for (PlatformRole pr : roles.findByRoleIn(List.of("VERIFICATION_REVIEWER", "VERIFICATION_ADMIN"))) {
            if (pr.getUserId().equals(r.getApplicantId())) continue;
            events.publishEvent(new DomainEvents.PushRequested(pr.getUserId(), null, "verification.queue",
                    "verify:" + r.getId() + ":" + event + ":" + r.getUpdatedAt().toEpochMilli() + ":" + pr.getRole(), data, false, false));
        }
    }

    /** Every member's app drops its cached badge for this community right away (no stale "verified"). */
    void membersChanged(Circle c, UUID actor) {
        Map<String, String> data = Map.of("circleId", c.getId().toString(), "event", "circle.verification", "actorId", actor == null ? "" : actor.toString());
        for (CircleMember m : members.findByCircleIdAndState(c.getId(), "ACTIVE")) {
            devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(m.getUserId())
                    .forEach(d -> events.publishEvent(new DomainEvents.RealtimeFrame(m.getUserId(), d.getId(), "circle.event", data)));
        }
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
