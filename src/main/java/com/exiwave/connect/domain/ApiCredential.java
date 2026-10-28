package com.exiwave.connect.domain;

import com.exiwave.connect.domain.ConnectEnums.CredentialStatus;
import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

/** Organization API key. Only a SHA-256 of the key is stored; the plaintext is shown once. */
@Entity
@Table(name = "api_credential")
public class ApiCredential {
    @Id private UUID id;
    @Column(name = "org_id", nullable = false) private UUID orgId;
    @Column(name = "name", nullable = false, length = 120) private String name;
    @Column(name = "key_prefix", nullable = false, length = 16) private String keyPrefix;
    @Column(name = "key_hash", nullable = false, length = 64) private String keyHash;
    @Enumerated(EnumType.STRING) @Column(name = "status", nullable = false, length = 16) private CredentialStatus status;
    @Column(name = "rate_limit_per_min", nullable = false) private int rateLimitPerMin;
    @Column(name = "last_used_at") private Instant lastUsedAt;
    @Column(name = "use_count", nullable = false) private long useCount;
    @Column(name = "created_by") private UUID createdBy;
    @Column(name = "created_at", nullable = false) private Instant createdAt;
    @Column(name = "revoked_at") private Instant revokedAt;
    @Column(name = "expires_at") private Instant expiresAt;

    protected ApiCredential() {}
    /** New row with a random id; callers set the remaining fields. */
    public static ApiCredential create() { ApiCredential e = new ApiCredential(); e.id = UUID.randomUUID(); return e; }

    public UUID getId() { return id; }
    public UUID getOrgId() { return orgId; }
    public ApiCredential setOrgId(UUID v) { this.orgId = v; return this; }
    public String getName() { return name; }
    public ApiCredential setName(String v) { this.name = v; return this; }
    public String getKeyPrefix() { return keyPrefix; }
    public ApiCredential setKeyPrefix(String v) { this.keyPrefix = v; return this; }
    public String getKeyHash() { return keyHash; }
    public ApiCredential setKeyHash(String v) { this.keyHash = v; return this; }
    public CredentialStatus getStatus() { return status; }
    public ApiCredential setStatus(CredentialStatus v) { this.status = v; return this; }
    public int getRateLimitPerMin() { return rateLimitPerMin; }
    public ApiCredential setRateLimitPerMin(int v) { this.rateLimitPerMin = v; return this; }
    public Instant getLastUsedAt() { return lastUsedAt; }
    public ApiCredential setLastUsedAt(Instant v) { this.lastUsedAt = v; return this; }
    public long getUseCount() { return useCount; }
    public ApiCredential setUseCount(long v) { this.useCount = v; return this; }
    public UUID getCreatedBy() { return createdBy; }
    public ApiCredential setCreatedBy(UUID v) { this.createdBy = v; return this; }
    public Instant getCreatedAt() { return createdAt; }
    public ApiCredential setCreatedAt(Instant v) { this.createdAt = v; return this; }
    public Instant getRevokedAt() { return revokedAt; }
    public ApiCredential setRevokedAt(Instant v) { this.revokedAt = v; return this; }
    public Instant getExpiresAt() { return expiresAt; }
    public ApiCredential setExpiresAt(Instant v) { this.expiresAt = v; return this; }
}
