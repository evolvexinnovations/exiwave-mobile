package com.exiwave.identity.passkey;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

public final class PasskeyEntities {
    private PasskeyEntities() {}

    /** One registered passkey. {@code attestedCredential} is the authenticator's attested-credential-data (AAGUID, id, public key). */
    @Entity(name = "PasskeyCredential")
    @Table(name = "passkey_credential")
    public static class Credential {
        @Id
        private UUID id;
        @Column(name = "user_id", nullable = false)
        private UUID userId;
        @Column(name = "credential_id", nullable = false, length = 1400)
        private String credentialId;
        @Column(name = "attested_credential", nullable = false)
        private byte[] attestedCredential;
        @Column(name = "sign_count", nullable = false)
        private long signCount;
        @Column(name = "uv_initialized", nullable = false)
        private boolean uvInitialized;
        @Column(name = "backup_eligible", nullable = false)
        private boolean backupEligible;
        @Column(name = "backup_state", nullable = false)
        private boolean backupState;
        @Column(nullable = false, length = 120)
        private String transports = "";
        @Column(nullable = false, length = 64)
        private String name;
        @Column(name = "created_at", nullable = false)
        private Instant createdAt;
        @Column(name = "last_used_at")
        private Instant lastUsedAt;

        protected Credential() {}

        public Credential(UUID userId, String credentialId, byte[] attestedCredential, long signCount, boolean uvInitialized,
                          boolean backupEligible, boolean backupState, String transports, String name, Instant now) {
            this.id = UUID.randomUUID();
            this.userId = userId;
            this.credentialId = credentialId;
            this.attestedCredential = attestedCredential;
            this.signCount = signCount;
            this.uvInitialized = uvInitialized;
            this.backupEligible = backupEligible;
            this.backupState = backupState;
            this.transports = transports == null ? "" : transports;
            this.name = name;
            this.createdAt = now;
        }

        public UUID getId() { return id; }
        public UUID getUserId() { return userId; }
        public String getCredentialId() { return credentialId; }
        public byte[] getAttestedCredential() { return attestedCredential; }
        public long getSignCount() { return signCount; }
        public boolean isUvInitialized() { return uvInitialized; }
        public boolean isBackupEligible() { return backupEligible; }
        public boolean isBackupState() { return backupState; }
        public String getTransports() { return transports; }
        public String getName() { return name; }
        public Instant getCreatedAt() { return createdAt; }
        public Instant getLastUsedAt() { return lastUsedAt; }

        public void used(long signCount, boolean uv, boolean backupState, Instant now) {
            this.signCount = signCount;
            if (uv) this.uvInitialized = true;
            this.backupState = backupState;
            this.lastUsedAt = now;
        }
    }

    /** A single-use WebAuthn challenge (5 minutes). */
    @Entity(name = "PasskeyChallenge")
    @Table(name = "passkey_challenge")
    public static class Challenge {
        @Id
        private UUID id;
        @Column(nullable = false, length = 12)
        private String purpose;
        @Column(name = "user_id")
        private UUID userId;
        @Column(nullable = false)
        private byte[] challenge;
        @Column(name = "created_at", nullable = false)
        private Instant createdAt;
        @Column(name = "expires_at", nullable = false)
        private Instant expiresAt;
        @Column(name = "used_at")
        private Instant usedAt;

        protected Challenge() {}

        public Challenge(String purpose, UUID userId, byte[] challenge, Instant now, Instant expiresAt) {
            this.id = UUID.randomUUID();
            this.purpose = purpose;
            this.userId = userId;
            this.challenge = challenge;
            this.createdAt = now;
            this.expiresAt = expiresAt;
        }

        public UUID getId() { return id; }
        public String getPurpose() { return purpose; }
        public UUID getUserId() { return userId; }
        public byte[] getChallenge() { return challenge; }
        public Instant getExpiresAt() { return expiresAt; }
        public boolean isUsable(Instant now) { return usedAt == null && expiresAt.isAfter(now); }
        public void consume(Instant now) { this.usedAt = now; }
    }
}
