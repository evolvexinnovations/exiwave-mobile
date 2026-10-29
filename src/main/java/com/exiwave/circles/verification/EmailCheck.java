package com.exiwave.circles.verification;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

/**
 * One work-email check for a community: a 6-digit code mailed to the address. Only the domain and a hash of
 * the address are kept (the full address is not stored).
 */
@Entity
@Table(name = "community_email_check")
public class EmailCheck {
    @Id private UUID id;
    @Column(name = "circle_id", nullable = false) private UUID circleId;
    @Column(name = "user_id", nullable = false) private UUID userId;
    @Column(name = "email_domain", nullable = false) private String emailDomain;
    @Column(name = "email_hash", nullable = false) private String emailHash;
    @Column(name = "org_name", nullable = false) private String orgName;
    @Column(name = "sector", nullable = false) private String sector;
    @Column(name = "code_hash", nullable = false) private String codeHash;
    @Column(name = "attempts", nullable = false) private int attempts;
    @Column(name = "expires_at", nullable = false) private Instant expiresAt;
    @Column(name = "verified_at") private Instant verifiedAt;
    @Column(name = "created_at", nullable = false) private Instant createdAt;

    protected EmailCheck() {}

    public EmailCheck(UUID circleId, UUID userId, String emailDomain, String emailHash, String orgName, String sector, String codeHash, Instant expiresAt, Instant now) {
        this.id = UUID.randomUUID(); this.circleId = circleId; this.userId = userId; this.emailDomain = emailDomain; this.emailHash = emailHash;
        this.orgName = orgName; this.sector = sector; this.codeHash = codeHash; this.attempts = 0; this.expiresAt = expiresAt; this.createdAt = now;
    }

    public UUID getId() { return id; }
    public UUID getCircleId() { return circleId; }
    public UUID getUserId() { return userId; }
    public String getEmailDomain() { return emailDomain; }
    public String getEmailHash() { return emailHash; }
    public String getOrgName() { return orgName; }
    public String getSector() { return sector; }
    public String getCodeHash() { return codeHash; }
    public int getAttempts() { return attempts; }
    public Instant getExpiresAt() { return expiresAt; }
    public Instant getVerifiedAt() { return verifiedAt; }
    public Instant getCreatedAt() { return createdAt; }
    public void failedAttempt() { this.attempts++; }
    public void verified(Instant now) { this.verifiedAt = now; }
}
