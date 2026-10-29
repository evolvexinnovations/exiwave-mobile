package com.exiwave.circles.verification;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "community_verification_request")
public class VerificationRequest {
    @Id private UUID id;
    @Column(name = "circle_id", nullable = false) private UUID circleId;
    @Column(name = "applicant_id", nullable = false) private UUID applicantId;
    @Column(nullable = false, length = 16) private String sector;
    @Column(name = "requested_level", nullable = false, length = 24) private String requestedLevel;
    @Column(nullable = false, length = 16) private String status;
    @Column(name = "org_name", nullable = false, length = 120) private String orgName;
    @Column(name = "org_type", nullable = false, length = 60) private String orgType;
    @Column(name = "applicant_relationship", nullable = false, length = 120) private String applicantRelationship;
    @Column(name = "contact_email", length = 160) private String contactEmail;
    @Column(name = "contact_phone", length = 20) private String contactPhone;
    @Column(length = 200) private String website;
    @Column(name = "applicant_note", length = 1000) private String applicantNote;
    @Column(name = "declaration_at", nullable = false) private Instant declarationAt;
    @Column(name = "info_request", length = 1000) private String infoRequest;
    @Column(name = "applicant_response", length = 1000) private String applicantResponse;
    @Column(name = "approved_level", length = 24) private String approvedLevel;
    @Column(name = "reviewer_id") private UUID reviewerId;
    @Column(name = "decision_reason", length = 500) private String decisionReason;
    @Column(name = "reviewer_notes", length = 1000) private String reviewerNotes;
    @Column(name = "created_at", nullable = false) private Instant createdAt;
    @Column(name = "submitted_at") private Instant submittedAt;
    @Column(name = "decided_at") private Instant decidedAt;
    @Column(name = "updated_at", nullable = false) private Instant updatedAt;
    @Version private long version;

    protected VerificationRequest() {}

    public VerificationRequest(UUID circleId, UUID applicantId, String sector, String requestedLevel, String orgName, String orgType,
                               String relationship, String contactEmail, String contactPhone, String website, String note, Instant now) {
        this.id = UUID.randomUUID();
        this.circleId = circleId; this.applicantId = applicantId; this.sector = sector; this.requestedLevel = requestedLevel;
        this.status = "DRAFT"; this.orgName = orgName; this.orgType = orgType; this.applicantRelationship = relationship;
        this.contactEmail = contactEmail; this.contactPhone = contactPhone; this.website = website; this.applicantNote = note;
        this.declarationAt = now; this.createdAt = now; this.updatedAt = now;
    }

    public UUID getId() { return id; }
    public UUID getCircleId() { return circleId; }
    public UUID getApplicantId() { return applicantId; }
    public String getSector() { return sector; }
    public String getRequestedLevel() { return requestedLevel; }
    public String getStatus() { return status; }
    public String getOrgName() { return orgName; }
    public String getOrgType() { return orgType; }
    public String getApplicantRelationship() { return applicantRelationship; }
    public String getContactEmail() { return contactEmail; }
    public String getContactPhone() { return contactPhone; }
    public String getWebsite() { return website; }
    public String getApplicantNote() { return applicantNote; }
    public Instant getDeclarationAt() { return declarationAt; }
    public String getInfoRequest() { return infoRequest; }
    public String getApplicantResponse() { return applicantResponse; }
    public String getApprovedLevel() { return approvedLevel; }
    public UUID getReviewerId() { return reviewerId; }
    public String getDecisionReason() { return decisionReason; }
    public String getReviewerNotes() { return reviewerNotes; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getSubmittedAt() { return submittedAt; }
    public Instant getDecidedAt() { return decidedAt; }
    public Instant getUpdatedAt() { return updatedAt; }
    public VerificationPolicy.RequestStatus status() { return VerificationPolicy.RequestStatus.valueOf(status); }

    public void submit(Instant now) { status = "PENDING"; if (submittedAt == null) submittedAt = now; updatedAt = now; }
    public void needInfo(UUID reviewer, String message, String notes, Instant now) { status = "NEEDS_INFO"; infoRequest = message; reviewerId = reviewer; if (notes != null) reviewerNotes = notes; updatedAt = now; }
    public void respond(String message, Instant now) { status = "PENDING"; applicantResponse = message; updatedAt = now; }
    public void approve(UUID reviewer, String level, String reason, String notes, Instant now) { status = "APPROVED"; approvedLevel = level; reviewerId = reviewer; decisionReason = reason; if (notes != null) reviewerNotes = notes; decidedAt = now; updatedAt = now; }
    public void reject(UUID reviewer, String reason, String notes, Instant now) { status = "REJECTED"; reviewerId = reviewer; decisionReason = reason; if (notes != null) reviewerNotes = notes; decidedAt = now; updatedAt = now; }
    public void withdraw(Instant now) { status = "WITHDRAWN"; decidedAt = now; updatedAt = now; }
}
