package com.exiwave.circles.verification;

import com.exiwave.circles.Circle;
import jakarta.validation.constraints.*;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public final class VerificationDtos {
    private VerificationDtos() {}

    /**
     * What anyone who can see the community is told. Organization name, level and dates appear ONLY while the
     * badge is active; evidence, reviewer notes and applicant details never appear here.
     */
    public record BadgeView(String sector, String status, boolean active, String level, String label, String orgName,
                            Instant verifiedAt, Instant expiresAt, boolean reviewNeeded, String explanation) {

        public static BadgeView of(Circle c, Instant now) {
            VerificationPolicy.Sector sector = c.getSector() == null ? null : VerificationPolicy.Sector.valueOf(c.getSector());
            String status = VerificationPolicy.effectiveStatus(c.getVerificationStatus(), c.getVerificationExpiresAt(), now);
            boolean active = VerificationPolicy.activeBadge(c.getVerificationStatus(), c.getVerificationExpiresAt(), c.isVerificationReviewNeeded(), now);
            VerificationPolicy.Level level = active && c.getVerificationLevel() != null ? VerificationPolicy.Level.valueOf(c.getVerificationLevel()) : null;
            VerificationPolicy.Sector badgeSector = active && c.getVerifiedSector() != null ? VerificationPolicy.Sector.valueOf(c.getVerifiedSector()) : sector;
            return new BadgeView(c.getSector(), status, active,
                    level == null ? null : level.name(),
                    level == null || badgeSector == null ? null : VerificationPolicy.levelLabel(badgeSector, level),
                    active ? c.getVerifiedOrgName() : null,
                    active ? c.getVerifiedAt() : null,
                    active ? c.getVerificationExpiresAt() : null,
                    "VERIFIED".equals(c.getVerificationStatus()) && c.isVerificationReviewNeeded(),
                    VerificationPolicy.explanation(badgeSector, level));
        }
    }

    // ---------------------------------------------------------------- applicant

    public record CreateRequest(
            @NotNull @Pattern(regexp = "COMMUNITY_IDENTITY|ORGANIZATION_IDENTITY|OFFICIAL_AUTHORIZATION") String requestedLevel,
            @NotBlank @Size(max = 120) String orgName,
            @NotBlank @Size(max = 60) String orgType,
            @NotBlank @Size(max = 120) String relationship,
            @Email @Size(max = 160) String contactEmail,
            @Pattern(regexp = "^\\+[1-9][0-9]{6,14}$", message = "Use an international number, e.g. +919876543210.") String contactPhone,
            @Size(max = 200) @Pattern(regexp = "^(https?://)?[A-Za-z0-9.-]+\\.[A-Za-z]{2,}(/.*)?$", message = "Enter a valid website address.") String website,
            @Size(max = 1000) String note,
            @NotNull @AssertTrue(message = "Please confirm the information is accurate.") Boolean declaration) {}

    /** Work-email verification: an official address at the organization (never Gmail/Yahoo/Outlook). */
    public record WorkEmailStart(@NotBlank @Email @Size(max = 254) String email, @NotBlank @Size(max = 120) String orgName) {}
    public record WorkEmailConfirm(@NotBlank @Pattern(regexp = "^\\s*\\d{6}\\s*$", message = "Enter the 6-digit code.") String code) {}

    public record RespondRequest(@NotBlank @Size(max = 1000) String message) {}

    public record EvidenceView(UUID id, String fileName, String contentType, int sizeBytes, Instant uploadedAt) {
        static EvidenceView of(VerificationRepositories.EvidenceMeta m) { return new EvidenceView(m.id(), m.fileName(), m.contentType(), m.sizeBytes(), m.createdAt()); }
    }

    /** The applicant's own view of a request (no reviewer notes, no reviewer identity). */
    public record RequestView(UUID id, UUID circleId, String status, String sector, String requestedLevel, String orgName, String orgType,
                              String relationship, String contactEmail, String contactPhone, String website, String note,
                              String infoRequest, String applicantResponse, String approvedLevel, String decisionReason,
                              Instant createdAt, Instant submittedAt, Instant decidedAt, List<EvidenceView> evidence) {
        static RequestView of(VerificationRequest r, List<EvidenceView> ev) {
            return new RequestView(r.getId(), r.getCircleId(), r.getStatus(), r.getSector(), r.getRequestedLevel(), r.getOrgName(), r.getOrgType(),
                    r.getApplicantRelationship(), r.getContactEmail(), r.getContactPhone(), r.getWebsite(), r.getApplicantNote(),
                    r.getInfoRequest(), r.getApplicantResponse(), r.getApprovedLevel(), r.getDecisionReason(),
                    r.getCreatedAt(), r.getSubmittedAt(), r.getDecidedAt(), ev);
        }
    }

    /** GET /circles/{id}/verification: the public badge, plus — for the community's managers — their latest request. */
    /** The verified official work email for this community (managers only): domain + when; never the full address. */
    public record WorkEmailView(String domain, String orgName, Instant verifiedAt) {}

    public record CommunityVerification(BadgeView badge, boolean canManage, RequestView latestRequest, boolean canRequest, String cannotRequestReason,
                                        WorkEmailView workEmail) {}

    // ---------------------------------------------------------------- reviewers

    public record ApproveRequest(@NotNull @Pattern(regexp = "COMMUNITY_IDENTITY|ORGANIZATION_IDENTITY|OFFICIAL_AUTHORIZATION") String level,
                                 @Size(max = 120) String orgName,
                                 @NotBlank @Size(max = 500) String reason,
                                 @Size(max = 1000) String notes,
                                 @Min(30) @Max(1095) Integer validDays) {}
    public record DecisionRequest(@NotBlank @Size(max = 500) String reason, @Size(max = 1000) String notes) {}
    public record InfoRequest(@NotBlank @Size(max = 1000) String message, @Size(max = 1000) String notes) {}
    public record CommunityAction(@NotBlank @Size(max = 500) String reason) {}

    public record ReviewQueueItem(UUID id, UUID circleId, String circleName, String status, String sector, String requestedLevel,
                                  String orgName, String orgType, Instant submittedAt, int evidenceCount) {}

    public record HistoryEntry(String action, String fromStatus, String toStatus, String level, String sector, String reason,
                               UUID actorId, Instant at) {}

    public record ReviewDetail(UUID id, UUID circleId, String circleName, String circleDescription, long memberCount,
                               UUID applicantId, String applicantName, String status, String sector, String requestedLevel,
                               String orgName, String orgType, String relationship, String contactEmail, String contactPhone,
                               String website, String note, Instant declarationAt, String infoRequest, String applicantResponse,
                               String approvedLevel, String decisionReason, String reviewerNotes, UUID reviewerId,
                               Instant submittedAt, Instant decidedAt, List<EvidenceView> evidence, BadgeView currentBadge,
                               List<HistoryEntry> history, boolean canGrantOfficial,
                               /** The contact email on the request was proven by an emailed code (an official mailbox, not Gmail/Yahoo/…). */
                               boolean workEmailVerified, Instant workEmailVerifiedAt) {}

    public record Summary(long totalCommunities, java.util.Map<String, Long> bySector, long unverified, long pendingRequests,
                          long needsInfo, long verified, long rejectedRequests, long suspended, long revoked, long expired) {}

    public record RolesView(List<String> roles, boolean reviewer, boolean admin) {}

    public record GrantRole(@NotNull UUID userId, @NotNull @Pattern(regexp = "VERIFICATION_REVIEWER|VERIFICATION_ADMIN") String role,
                            boolean grant, @Size(max = 200) String note) {}
}
