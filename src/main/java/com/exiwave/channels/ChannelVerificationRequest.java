package com.exiwave.channels;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

/** A channel owner's request for the verified badge (3 Dec), decided by a platform verification reviewer. */
@Entity
@Table(name = "channel_verification_request")
public class ChannelVerificationRequest {
    @Id private UUID id;
    @Column(name = "channel_id", nullable = false) private UUID channelId;
    @Column(name = "requested_by", nullable = false) private UUID requestedBy;
    @Column(name = "org_name", nullable = false, length = 120) private String orgName;
    @Column(nullable = false, length = 24) private String category;
    @Column(length = 200) private String website;
    @Column(name = "official_email", length = 200) private String officialEmail;
    @Column(length = 1000) private String note;
    @Column(nullable = false, length = 12) private String status = "PENDING";
    @Column(name = "reviewer_id") private UUID reviewerId;
    @Column(name = "review_note", length = 500) private String reviewNote;
    @Column(name = "created_at", nullable = false) private Instant createdAt;
    @Column(name = "decided_at") private Instant decidedAt;
    /** 23 Dec: set when the request came with a paid plan (MONTHLY / YEARLY) — reviewed first, badge until the plan ends. */
    @Column(length = 8) private String plan;
    @Column(name = "payment_id") private UUID paymentId;
    public String getPlan() { return plan; }
    public UUID getPaymentId() { return paymentId; }
    public void paidWith(String plan, UUID paymentId) { this.plan = plan; this.paymentId = paymentId; }

    protected ChannelVerificationRequest() {}

    public ChannelVerificationRequest(UUID channelId, UUID requestedBy, String orgName, String category, String website,
                                      String officialEmail, String note, Instant now) {
        this.id = UUID.randomUUID();
        this.channelId = channelId; this.requestedBy = requestedBy; this.orgName = orgName; this.category = category;
        this.website = website; this.officialEmail = officialEmail; this.note = note; this.createdAt = now;
    }

    public UUID getId() { return id; }
    public UUID getChannelId() { return channelId; }
    public UUID getRequestedBy() { return requestedBy; }
    public String getOrgName() { return orgName; }
    public String getCategory() { return category; }
    public String getWebsite() { return website; }
    public String getOfficialEmail() { return officialEmail; }
    public String getNote() { return note; }
    public String getStatus() { return status; }
    public UUID getReviewerId() { return reviewerId; }
    public String getReviewNote() { return reviewNote; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getDecidedAt() { return decidedAt; }
    public boolean isPending() { return "PENDING".equals(status); }

    public void decide(String status, UUID reviewer, String reviewNote, Instant now) {
        this.status = status; this.reviewerId = reviewer; this.reviewNote = reviewNote; this.decidedAt = now;
    }
}
