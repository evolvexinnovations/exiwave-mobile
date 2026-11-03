package com.exiwave.connect.trust;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

/** A business account's request for its category tick. Status changes only through {@link BusinessVerificationService}. */
@Entity
@Table(name = "business_verification_request")
public class BusinessVerificationRequest {
    @Id private UUID id;
    @Column(name = "business_account_id", nullable = false) private UUID businessAccountId;
    @Column(name = "org_id", nullable = false) private UUID orgId;
    @Column(name = "applicant_id", nullable = false) private UUID applicantId;
    @Column(nullable = false, length = 24) private String category;
    @Column(nullable = false, length = 16) private String status;
    @Column(name = "legal_name", nullable = false, length = 160) private String legalName;
    @Column(name = "registration_type", nullable = false, length = 16) private String registrationType;
    @Column(name = "registration_number", length = 40) private String registrationNumber;
    @Column(name = "contact_email", length = 160) private String contactEmail;
    @Column(length = 200) private String website;
    @Column(length = 300) private String address;
    @Column(name = "applicant_note", length = 1000) private String applicantNote;
    @Column(name = "declaration_at", nullable = false) private Instant declarationAt;
    @Column(name = "risk_score", nullable = false) private int riskScore;
    @Column(name = "risk_flags", nullable = false, length = 2000) private String riskFlags = "";
    @Column(name = "info_request", length = 1000) private String infoRequest;
    @Column(name = "applicant_response", length = 1000) private String applicantResponse;
    @Column(name = "reviewer_id") private UUID reviewerId;
    @Column(name = "decision_reason", length = 500) private String decisionReason;
    @Column(name = "reviewer_notes", length = 1000) private String reviewerNotes;
    @Column(name = "created_at", nullable = false) private Instant createdAt;
    @Column(name = "submitted_at") private Instant submittedAt;
    @Column(name = "decided_at") private Instant decidedAt;
    @Column(name = "updated_at", nullable = false) private Instant updatedAt;
    @Version private long version;

    protected BusinessVerificationRequest() {}

    public BusinessVerificationRequest(UUID businessAccountId, UUID orgId, UUID applicantId, String category, String legalName, String registrationType,
                                       String registrationNumber, String contactEmail, String website, String address, String note, Instant now) {
        this.id = UUID.randomUUID();
        this.businessAccountId = businessAccountId; this.orgId = orgId; this.applicantId = applicantId; this.category = category;
        this.status = "DRAFT"; this.legalName = legalName; this.registrationType = registrationType; this.registrationNumber = registrationNumber;
        this.contactEmail = contactEmail; this.website = website; this.address = address; this.applicantNote = note;
        this.declarationAt = now; this.createdAt = now; this.updatedAt = now;
    }

    public UUID getId() { return id; }
    public UUID getBusinessAccountId() { return businessAccountId; }
    public UUID getOrgId() { return orgId; }
    public UUID getApplicantId() { return applicantId; }
    public String getCategory() { return category; }
    public String getStatus() { return status; }
    public String getLegalName() { return legalName; }
    public String getRegistrationType() { return registrationType; }
    public String getRegistrationNumber() { return registrationNumber; }
    public String getContactEmail() { return contactEmail; }
    public String getWebsite() { return website; }
    public String getAddress() { return address; }
    public String getApplicantNote() { return applicantNote; }
    public Instant getDeclarationAt() { return declarationAt; }
    public int getRiskScore() { return riskScore; }
    public String getRiskFlags() { return riskFlags; }
    public String getInfoRequest() { return infoRequest; }
    public String getApplicantResponse() { return applicantResponse; }
    public UUID getReviewerId() { return reviewerId; }
    public String getDecisionReason() { return decisionReason; }
    public String getReviewerNotes() { return reviewerNotes; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getSubmittedAt() { return submittedAt; }
    public Instant getDecidedAt() { return decidedAt; }
    public Instant getUpdatedAt() { return updatedAt; }
    public boolean open() { return "DRAFT".equals(status) || "PENDING".equals(status) || "NEEDS_INFO".equals(status); }

    void risk(int score, String flags, Instant now) { this.riskScore = score; this.riskFlags = flags.length() > 2000 ? flags.substring(0, 2000) : flags; this.updatedAt = now; }
    void submit(Instant now) { status = "PENDING"; if (submittedAt == null) submittedAt = now; updatedAt = now; }
    void needInfo(UUID reviewer, String message, String notes, Instant now) { status = "NEEDS_INFO"; infoRequest = message; reviewerId = reviewer; if (notes != null) reviewerNotes = notes; updatedAt = now; }
    void respond(String message, Instant now) { status = "PENDING"; applicantResponse = message; updatedAt = now; }
    void approve(UUID reviewer, String reason, String notes, Instant now) { status = "APPROVED"; reviewerId = reviewer; decisionReason = reason; if (notes != null) reviewerNotes = notes; decidedAt = now; updatedAt = now; }
    void reject(UUID reviewer, String reason, String notes, Instant now) { status = "REJECTED"; reviewerId = reviewer; decisionReason = reason; if (notes != null) reviewerNotes = notes; decidedAt = now; updatedAt = now; }
    void withdraw(Instant now) { status = "WITHDRAWN"; decidedAt = now; updatedAt = now; }
}
