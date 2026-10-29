package com.exiwave.circles.verification;

import jakarta.persistence.*;

import java.io.Serializable;
import java.time.Instant;
import java.util.Objects;
import java.util.UUID;

/** A person's platform role (granted by an operator through the internal API, never by the app). */
@Entity
@Table(name = "platform_role")
@IdClass(PlatformRole.Key.class)
public class PlatformRole {
    @Id @Column(name = "user_id") private UUID userId;
    @Id @Column(length = 32) private String role;
    @Column(name = "granted_at", nullable = false) private Instant grantedAt;
    @Column(length = 200) private String note;

    protected PlatformRole() {}
    public PlatformRole(UUID userId, String role, Instant grantedAt, String note) { this.userId = userId; this.role = role; this.grantedAt = grantedAt; this.note = note; }
    public UUID getUserId() { return userId; }
    public String getRole() { return role; }
    public Instant getGrantedAt() { return grantedAt; }

    public static class Key implements Serializable {
        private UUID userId; private String role;
        public Key() {}
        public Key(UUID userId, String role) { this.userId = userId; this.role = role; }
        @Override public boolean equals(Object o) { return o instanceof Key k && Objects.equals(userId, k.userId) && Objects.equals(role, k.role); }
        @Override public int hashCode() { return Objects.hash(userId, role); }
    }
}
