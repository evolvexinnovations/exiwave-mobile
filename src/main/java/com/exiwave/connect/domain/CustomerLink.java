package com.exiwave.connect.domain;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

/** An ExiWave user linked to their customer number at a business (for alerts). */
@Entity
@Table(name = "customer_link")
public class CustomerLink {
    @Id private UUID id;
    @Column(name = "org_id", nullable = false) private UUID orgId;
    @Column(name = "business_account_id", nullable = false) private UUID businessAccountId;
    @Column(name = "external_ref", nullable = false, length = 120) private String externalRef;
    @Column(name = "user_id", nullable = false) private UUID userId;
    @Column(nullable = false, length = 16) private String status;
    @Column(name = "created_at", nullable = false) private Instant createdAt;
    @Column(name = "revoked_at") private Instant revokedAt;
    @Column(name = "revoked_by", length = 16) private String revokedBy;

    protected CustomerLink() {}

    public CustomerLink(UUID orgId, UUID businessAccountId, String externalRef, UUID userId, Instant now) {
        this.id = UUID.randomUUID();
        this.orgId = orgId;
        this.businessAccountId = businessAccountId;
        this.externalRef = externalRef;
        this.userId = userId;
        this.status = "ACTIVE";
        this.createdAt = now;
    }

    public UUID getId() { return id; }
    public UUID getOrgId() { return orgId; }
    public UUID getBusinessAccountId() { return businessAccountId; }
    public String getExternalRef() { return externalRef; }
    public UUID getUserId() { return userId; }
    public String getStatus() { return status; }
    public boolean isActive() { return "ACTIVE".equals(status); }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getRevokedAt() { return revokedAt; }
    public String getRevokedBy() { return revokedBy; }
    public CustomerLink revoke(String by, Instant now) { this.status = "REVOKED"; this.revokedBy = by; this.revokedAt = now; return this; }
}
