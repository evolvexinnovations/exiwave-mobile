package com.exiwave.circles;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

/** A Real-Life Circle: an activity/interest community with shared coordination items. Not a chat group. */
@Entity
@Table(name = "circle")
public class Circle {
    @Id
    private UUID id;
    @Column(nullable = false, length = 100)
    private String name;
    @Column(nullable = false, length = 16)
    private String kind;
    @Column(nullable = false, length = 500)
    private String description = "";
    @Column(name = "created_by", nullable = false)
    private UUID createdBy;
    @Column(name = "created_at", nullable = false)
    private Instant createdAt;
    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;
    @Column(name = "deleted_at")
    private Instant deletedAt;
    @Column(length = 16)
    private String sector;
    @Column(name = "verification_status", nullable = false, length = 16)
    private String verificationStatus = "UNVERIFIED";
    @Column(name = "verification_level", length = 24)
    private String verificationLevel;
    @Column(name = "verified_sector", length = 16)
    private String verifiedSector;
    @Column(name = "verified_org_name", length = 120)
    private String verifiedOrgName;
    @Column(name = "verified_at")
    private Instant verifiedAt;
    @Column(name = "verification_expires_at")
    private Instant verificationExpiresAt;
    @Column(name = "verified_by")
    private UUID verifiedBy;
    @Column(name = "verification_review_needed", nullable = false)
    private boolean verificationReviewNeeded;
    @Column(name = "expiry_notified_at")
    private Instant expiryNotifiedAt;
    /** The community's announcement group (only admins post; members mirror the community). Null for old communities until created. */
    @Column(name = "announcement_group_id")
    private UUID announcementGroupId;
    @Column(name = "avatar_updated_at") private Instant avatarUpdatedAt;
    @Column(name = "cover_updated_at") private Instant coverUpdatedAt;
    @Column(length = 32) private String category;
    @Column(length = 200) private String website;
    @Column(length = 1000) private String info;
    @Column(length = 2000) private String rules;
    /** Who may create groups in this circle: ADMINS (owner + admins, default), MODERATORS, MEMBERS. */
    @Column(name = "group_create_policy", nullable = false, length = 16) private String groupCreatePolicy = "ADMINS";
    @Version
    private long version;

    protected Circle() {}

    public Circle(String name, String kind, String description, UUID createdBy, Instant now) {
        this.id = UUID.randomUUID();
        this.name = name;
        this.kind = kind;
        this.description = description == null ? "" : description;
        this.createdBy = createdBy;
        this.createdAt = now;
        this.updatedAt = now;
    }

    public UUID getId() { return id; }
    public String getName() { return name; }
    public String getKind() { return kind; }
    public String getDescription() { return description; }
    public UUID getCreatedBy() { return createdBy; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }
    public long getVersion() { return version; }
    public boolean isDeleted() { return deletedAt != null; }
    public UUID getAnnouncementGroupId() { return announcementGroupId; }
    public void setAnnouncementGroupId(UUID groupId) { this.announcementGroupId = groupId; }

    public String getSector() { return sector; }
    public String getVerificationStatus() { return verificationStatus; }
    public String getVerificationLevel() { return verificationLevel; }
    public String getVerifiedSector() { return verifiedSector; }
    public String getVerifiedOrgName() { return verifiedOrgName; }
    public Instant getVerifiedAt() { return verifiedAt; }
    public Instant getVerificationExpiresAt() { return verificationExpiresAt; }
    public UUID getVerifiedBy() { return verifiedBy; }
    public boolean isVerificationReviewNeeded() { return verificationReviewNeeded; }
    public Instant getExpiryNotifiedAt() { return expiryNotifiedAt; }

    /**
     * Change the community's sector. Never grants anything; if the community is verified for a different
     * sector it is flagged for review (and its badge stops showing as active until a reviewer reconfirms).
     * Returns true when that flag was raised by this change.
     */
    public boolean setSector(String newSector, Instant now) {
        this.sector = newSector;
        this.updatedAt = now;
        boolean flag = "VERIFIED".equals(verificationStatus) && verifiedSector != null && !verifiedSector.equals(newSector);
        if (flag) this.verificationReviewNeeded = true;
        else if ("VERIFIED".equals(verificationStatus) && verifiedSector != null && verifiedSector.equals(newSector)) this.verificationReviewNeeded = false;
        return flag;
    }

    /** Only {@code CommunityVerificationService} calls these, after authorization and policy checks. */
    public void markVerificationPending() { if (!"VERIFIED".equals(verificationStatus) && !"SUSPENDED".equals(verificationStatus)) verificationStatus = "PENDING"; }
    public void markVerificationNotPending(String fallback) { if ("PENDING".equals(verificationStatus)) verificationStatus = fallback; }
    public void grantVerification(String level, String orgName, UUID reviewer, Instant now, Instant expiresAt) {
        this.verificationStatus = "VERIFIED";
        this.verificationLevel = level;
        this.verifiedSector = this.sector;
        this.verifiedOrgName = orgName;
        this.verifiedAt = now;
        this.verifiedBy = reviewer;
        this.verificationExpiresAt = expiresAt;
        this.verificationReviewNeeded = false;
        this.expiryNotifiedAt = null;
        this.updatedAt = now;
    }
    public void reconfirmSector(UUID reviewer, Instant now) {
        this.verifiedSector = this.sector;
        this.verificationReviewNeeded = false;
        this.verifiedBy = reviewer;
        this.updatedAt = now;
    }
    /** SUSPENDED (reversible), REVOKED / EXPIRED (final until a new approved request), REJECTED (a request was refused). */
    public void setVerificationStatus(String status, Instant now) {
        this.verificationStatus = status;
        if ("REVOKED".equals(status) || "REJECTED".equals(status) || "UNVERIFIED".equals(status)) {
            this.verificationLevel = null; this.verifiedOrgName = null; this.verifiedSector = null; this.verificationExpiresAt = null; this.verificationReviewNeeded = false;
        }
        this.updatedAt = now;
    }
    public void markExpiryNotified(Instant now) { this.expiryNotifiedAt = now; }

    public void update(String name, String description, Instant now) {
        if (name != null) this.name = name;
        if (description != null) this.description = description;
        this.updatedAt = now;
    }
    public Instant getAvatarUpdatedAt() { return avatarUpdatedAt; }
    public Instant getCoverUpdatedAt() { return coverUpdatedAt; }
    public String getCategory() { return category; }
    public String getWebsite() { return website; }
    public String getInfo() { return info; }
    public String getRules() { return rules; }
    /** Optional details (TC-247). Null = unchanged; blank = cleared. */
    public void updateDetails(String category, String website, String info, String rules, Instant now) {
        if (category != null) this.category = category.isBlank() ? null : category.trim();
        if (website != null) this.website = website.isBlank() ? null : website.trim();
        if (info != null) this.info = info.isBlank() ? null : info.trim();
        if (rules != null) this.rules = rules.isBlank() ? null : rules.trim();
        this.updatedAt = now;
    }
    public void markImage(String kind, Instant at, Instant now) {
        if ("AVATAR".equals(kind)) this.avatarUpdatedAt = at; else this.coverUpdatedAt = at;
        this.updatedAt = now;
    }
    public String getGroupCreatePolicy() { return groupCreatePolicy == null ? "ADMINS" : groupCreatePolicy; }
    public void setGroupCreatePolicy(String policy, Instant now) { this.groupCreatePolicy = policy; this.updatedAt = now; }
    public void delete(Instant now) { this.deletedAt = now; this.updatedAt = now; }
}
