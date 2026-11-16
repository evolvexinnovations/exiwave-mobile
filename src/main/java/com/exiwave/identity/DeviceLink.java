package com.exiwave.identity;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

/**
 * One device-linking attempt (WhatsApp-Web-style). A web client creates it (PENDING), the primary
 * device approves it (APPROVED, with an issued session stored transiently), and the web client then
 * claims the credentials (CLAIMED, credentials wiped). Short-lived and single-use.
 */
@Entity
@Table(name = "device_link")
public class DeviceLink {
    public enum Status { PENDING, APPROVED, CLAIMED, EXPIRED, DENIED }

    @Id private UUID id;
    @Column(nullable = false, length = 16) private String code;
    @Column(name = "pairing_nonce_hash", nullable = false, length = 64) private String pairingNonceHash;
    @Column(name = "claim_token_hash", nullable = false, length = 64) private String claimTokenHash;
    @Enumerated(EnumType.STRING) @Column(nullable = false, length = 16) private Status status = Status.PENDING;
    @Column(name = "approved_user_id") private UUID approvedUserId;
    @Column(name = "approved_device_id") private UUID approvedDeviceId;
    @Column(name = "session_id") private UUID sessionId;
    @Column(name = "issued_refresh_token", length = 128) private String issuedRefreshToken;
    @Column(name = "issued_access_token") private String issuedAccessToken;
    @Column(name = "access_expires_at") private Instant accessExpiresAt;
    @Column(name = "created_at", nullable = false) private Instant createdAt;
    @Column(name = "approved_at") private Instant approvedAt;
    @Column(name = "expires_at", nullable = false) private Instant expiresAt;
    /** The starting browser's User-Agent (≤ 512), used only to name the linked device. */
    @Column(name = "user_agent", length = 512) private String userAgent;

    protected DeviceLink() {}

    public DeviceLink(String code, String pairingNonceHash, String claimTokenHash, Instant now, Instant expiresAt) {
        this.id = UUID.randomUUID();
        this.code = code;
        this.pairingNonceHash = pairingNonceHash;
        this.claimTokenHash = claimTokenHash;
        this.createdAt = now;
        this.expiresAt = expiresAt;
    }

    public DeviceLink(String code, String pairingNonceHash, String claimTokenHash, Instant now, Instant expiresAt, String userAgent) {
        this(code, pairingNonceHash, claimTokenHash, now, expiresAt);
        this.userAgent = userAgent == null || userAgent.length() <= 512 ? userAgent : userAgent.substring(0, 512);
    }

    public UUID getId() { return id; }
    public String getCode() { return code; }
    public String getPairingNonceHash() { return pairingNonceHash; }
    public String getClaimTokenHash() { return claimTokenHash; }
    public Status getStatus() { return status; }
    public UUID getApprovedUserId() { return approvedUserId; }
    public UUID getApprovedDeviceId() { return approvedDeviceId; }
    public UUID getSessionId() { return sessionId; }
    public String getIssuedRefreshToken() { return issuedRefreshToken; }
    public String getIssuedAccessToken() { return issuedAccessToken; }
    public Instant getAccessExpiresAt() { return accessExpiresAt; }
    public Instant getExpiresAt() { return expiresAt; }
    public String getUserAgent() { return userAgent; }

    public boolean isExpired(Instant now) { return now.isAfter(expiresAt); }

    public void approve(UUID userId, UUID deviceId, UUID sessionId, String refreshToken, String accessToken, Instant accessExpiresAt, Instant now) {
        this.status = Status.APPROVED;
        this.approvedUserId = userId;
        this.approvedDeviceId = deviceId;
        this.sessionId = sessionId;
        this.issuedRefreshToken = refreshToken;
        this.issuedAccessToken = accessToken;
        this.accessExpiresAt = accessExpiresAt;
        this.approvedAt = now;
    }

    /** Hand the credentials over exactly once, then wipe them from the row. */
    public void markClaimed() {
        this.status = Status.CLAIMED;
        this.issuedRefreshToken = null;
        this.issuedAccessToken = null;
    }

    public void expire() { this.status = Status.EXPIRED; }
}
