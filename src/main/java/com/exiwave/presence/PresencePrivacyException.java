package com.exiwave.presence;

import jakarta.persistence.*;

import java.io.Serializable;
import java.time.Instant;
import java.util.Objects;
import java.util.UUID;

/** "My contacts except …": one person excluded from seeing a user's last seen / online. */
@Entity
@Table(name = "presence_privacy_exception")
@IdClass(PresencePrivacyException.Key.class)
public class PresencePrivacyException {
    @Id @Column(name = "user_id") private UUID userId;
    @Id @Column(name = "excluded_id") private UUID excludedId;
    @Column(name = "created_at", nullable = false) private Instant createdAt;

    protected PresencePrivacyException() {}

    public PresencePrivacyException(UUID userId, UUID excludedId, Instant now) {
        this.userId = userId;
        this.excludedId = excludedId;
        this.createdAt = now;
    }

    public UUID getUserId() { return userId; }
    public UUID getExcludedId() { return excludedId; }

    public static class Key implements Serializable {
        private UUID userId;
        private UUID excludedId;
        public Key() {}
        public Key(UUID userId, UUID excludedId) { this.userId = userId; this.excludedId = excludedId; }
        @Override public boolean equals(Object o) { return o instanceof Key k && Objects.equals(userId, k.userId) && Objects.equals(excludedId, k.excludedId); }
        @Override public int hashCode() { return Objects.hash(userId, excludedId); }
    }
}
