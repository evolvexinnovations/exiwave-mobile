package com.exiwave.connect.domain;

import com.exiwave.connect.domain.ConnectEnums.BusinessStatus;
import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

/** An organization's identity inside the ExiWave app: a BUSINESS app_user plus its hosted agent device. */
@Entity
@Table(name = "business_account")
public class BusinessAccount {
    @Id private UUID id;
    @Column(name = "org_id", nullable = false) private UUID orgId;
    @Column(name = "user_id", nullable = false) private UUID userId;
    @Column(name = "agent_device_id", nullable = false) private UUID agentDeviceId;
    @Column(nullable = false, length = 30) private String handle;
    @Column(name = "display_name", nullable = false, length = 80) private String displayName;
    /** {@link #nameKey(String)} of the display name; unique, so no two businesses can carry the same name. */
    @Column(name = "name_key", length = 120) private String nameKey;
    @Column(nullable = false, length = 200) private String about = "";
    @Enumerated(EnumType.STRING) @Column(nullable = false, length = 16) private BusinessStatus status;
    @Column(nullable = false) private boolean verified;
    @Column(name = "verified_at") private Instant verifiedAt;
    @Column(name = "verified_by") private UUID verifiedBy;
    @Enumerated(EnumType.STRING) @Column(length = 24) private com.exiwave.connect.domain.ConnectEnums.Industry category;
    /** The category tick: UNVERIFIED | PENDING | VERIFIED | REJECTED | SUSPENDED | REVOKED | EXPIRED (set only by the server). */
    @Column(name = "tick_status", nullable = false, length = 16) private String tickStatus = "UNVERIFIED";
    @Column(name = "tick_expires_at") private Instant tickExpiresAt;
    /** Paid plan: MONTHLY | YEARLY, active while planExpiresAt is in the future. */
    @Column(name = "plan_interval", length = 8) private String planInterval;
    @Column(name = "plan_expires_at") private Instant planExpiresAt;
    @Column(name = "plan_notified_at") private Instant planNotifiedAt;
    @Column(name = "created_by") private UUID createdBy;
    @Column(name = "created_at", nullable = false) private Instant createdAt;
    @Column(name = "updated_at", nullable = false) private Instant updatedAt;
    @Version private long version;

    protected BusinessAccount() {}
    public static BusinessAccount create() { BusinessAccount e = new BusinessAccount(); e.id = UUID.randomUUID(); return e; }

    public UUID getId() { return id; }
    public UUID getOrgId() { return orgId; }
    public BusinessAccount setOrgId(UUID v) { this.orgId = v; return this; }
    public UUID getUserId() { return userId; }
    public BusinessAccount setUserId(UUID v) { this.userId = v; return this; }
    public UUID getAgentDeviceId() { return agentDeviceId; }
    public BusinessAccount setAgentDeviceId(UUID v) { this.agentDeviceId = v; return this; }
    public String getHandle() { return handle; }
    public BusinessAccount setHandle(String v) { this.handle = v; return this; }
    public String getDisplayName() { return displayName; }
    public BusinessAccount setDisplayName(String v) { this.displayName = v; this.nameKey = nameKey(v); return this; }
    public String getNameKey() { return nameKey; }
    /** Only for the one-time backfill of accounts made before names had to be unique. */
    public BusinessAccount setNameKeyRaw(String v) { this.nameKey = v; return this; }

    /**
     * What makes two business names "the same": case, accents' compatibility forms, spaces and punctuation are ignored, so
     * "Mehatha Silk Sarees", "mehatha-silk  sarees" and "MEHATHA SILK SAREES." all collide. Letters of every script
     * (with their vowel signs) and digits count.
     */
    public static String nameKey(String name) {
        if (name == null) return null;
        String n = java.text.Normalizer.normalize(name, java.text.Normalizer.Form.NFKC).toLowerCase(java.util.Locale.ROOT);
        n = n.replaceAll("[^\\p{L}\\p{M}\\p{N}]", "");
        return n.length() > 120 ? n.substring(0, 120) : n;
    }
    public String getAbout() { return about; }
    public BusinessAccount setAbout(String v) { this.about = v == null ? "" : v; return this; }
    public BusinessStatus getStatus() { return status; }
    public BusinessAccount setStatus(BusinessStatus v) { this.status = v; return this; }
    public boolean isVerified() { return verified; }
    public Instant getVerifiedAt() { return verifiedAt; }
    public BusinessAccount setVerified(boolean v, UUID by, Instant at) { this.verified = v; this.verifiedBy = v ? by : null; this.verifiedAt = v ? at : null; return this; }
    public com.exiwave.connect.domain.ConnectEnums.Industry getCategory() { return category; }
    public BusinessAccount setCategory(com.exiwave.connect.domain.ConnectEnums.Industry v) { this.category = v; return this; }
    public String getTickStatus() { return tickStatus; }
    public Instant getTickExpiresAt() { return tickExpiresAt; }
    /** Keeps the legacy {@code verified} flag (directory listing, badge) in step with the tick. */
    public BusinessAccount setTick(String status, Instant expiresAt, UUID by, Instant now) {
        this.tickStatus = status;
        if ("VERIFIED".equals(status)) { if (expiresAt != null) this.tickExpiresAt = expiresAt; setVerified(true, by, now); }
        else setVerified(false, null, null);
        return this;
    }
    public boolean tickActive(Instant now) { return "VERIFIED".equals(tickStatus) && (tickExpiresAt == null || tickExpiresAt.isAfter(now)); }
    public String getPlanInterval() { return planInterval; }
    public Instant getPlanExpiresAt() { return planExpiresAt; }
    public Instant getPlanNotifiedAt() { return planNotifiedAt; }
    public BusinessAccount setPlan(String interval, Instant expiresAt) { this.planInterval = interval; this.planExpiresAt = expiresAt; this.planNotifiedAt = null; return this; }
    public BusinessAccount setPlanNotifiedAt(Instant v) { this.planNotifiedAt = v; return this; }
    public boolean planActive(Instant now) { return planExpiresAt != null && planExpiresAt.isAfter(now); }
    public UUID getCreatedBy() { return createdBy; }
    public BusinessAccount setCreatedBy(UUID v) { this.createdBy = v; return this; }
    public Instant getCreatedAt() { return createdAt; }
    public BusinessAccount setCreatedAt(Instant v) { this.createdAt = v; return this; }
    public Instant getUpdatedAt() { return updatedAt; }
    public BusinessAccount setUpdatedAt(Instant v) { this.updatedAt = v; return this; }
    public long getVersion() { return version; }
}
