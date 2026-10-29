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
    @Column(nullable = false, length = 200) private String about = "";
    @Enumerated(EnumType.STRING) @Column(nullable = false, length = 16) private BusinessStatus status;
    @Column(nullable = false) private boolean verified;
    @Column(name = "verified_at") private Instant verifiedAt;
    @Column(name = "verified_by") private UUID verifiedBy;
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
    public BusinessAccount setDisplayName(String v) { this.displayName = v; return this; }
    public String getAbout() { return about; }
    public BusinessAccount setAbout(String v) { this.about = v == null ? "" : v; return this; }
    public BusinessStatus getStatus() { return status; }
    public BusinessAccount setStatus(BusinessStatus v) { this.status = v; return this; }
    public boolean isVerified() { return verified; }
    public Instant getVerifiedAt() { return verifiedAt; }
    public BusinessAccount setVerified(boolean v, UUID by, Instant at) { this.verified = v; this.verifiedBy = v ? by : null; this.verifiedAt = v ? at : null; return this; }
    public UUID getCreatedBy() { return createdBy; }
    public BusinessAccount setCreatedBy(UUID v) { this.createdBy = v; return this; }
    public Instant getCreatedAt() { return createdAt; }
    public BusinessAccount setCreatedAt(Instant v) { this.createdAt = v; return this; }
    public Instant getUpdatedAt() { return updatedAt; }
    public BusinessAccount setUpdatedAt(Instant v) { this.updatedAt = v; return this; }
    public long getVersion() { return version; }
}
