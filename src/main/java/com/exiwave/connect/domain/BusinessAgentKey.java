package com.exiwave.connect.domain;

import jakarta.persistence.*;

import java.io.Serializable;
import java.time.Instant;
import java.util.Objects;
import java.util.UUID;

/** Encrypted private keys of a business agent device for one signed-prekey version. */
@Entity
@Table(name = "business_agent_key")
@IdClass(BusinessAgentKey.Key.class)
public class BusinessAgentKey {
    @Id @Column(name = "business_account_id") private UUID businessAccountId;
    @Id @Column(name = "key_version") private int keyVersion;
    @Column(name = "secrets_enc", nullable = false, columnDefinition = "text") private String secretsEnc;
    @Column(nullable = false, length = 16) private String status;
    @Column(name = "created_at", nullable = false) private Instant createdAt;
    @Column(name = "retired_at") private Instant retiredAt;

    protected BusinessAgentKey() {}

    public BusinessAgentKey(UUID businessAccountId, int keyVersion, String secretsEnc, Instant now) {
        this.businessAccountId = businessAccountId;
        this.keyVersion = keyVersion;
        this.secretsEnc = secretsEnc;
        this.status = "ACTIVE";
        this.createdAt = now;
    }

    public UUID getBusinessAccountId() { return businessAccountId; }
    public int getKeyVersion() { return keyVersion; }
    public String getSecretsEnc() { return secretsEnc; }
    public String getStatus() { return status; }
    public boolean isActive() { return "ACTIVE".equals(status); }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getRetiredAt() { return retiredAt; }
    public void retire(Instant now) { this.status = "RETIRED"; this.retiredAt = now; }

    public static class Key implements Serializable {
        private UUID businessAccountId;
        private int keyVersion;
        public Key() {}
        public Key(UUID businessAccountId, int keyVersion) { this.businessAccountId = businessAccountId; this.keyVersion = keyVersion; }
        @Override public boolean equals(Object o) { return o instanceof Key k && k.keyVersion == keyVersion && Objects.equals(k.businessAccountId, businessAccountId); }
        @Override public int hashCode() { return Objects.hash(businessAccountId, keyVersion); }
    }
}
