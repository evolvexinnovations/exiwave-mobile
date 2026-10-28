package com.exiwave.connect.domain;

import com.exiwave.connect.domain.ConnectEnums.PlatformRole;
import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

/** Admin Console operators. Absence of a row = no platform privileges. */
@Entity
@Table(name = "platform_admin")
public class PlatformAdmin {
    @Id @Column(name = "user_id") private UUID userId;
    @Enumerated(EnumType.STRING) @Column(nullable = false, length = 24) private PlatformRole role;
    @Column(name = "granted_by") private UUID grantedBy;
    @Column(name = "granted_at", nullable = false) private Instant grantedAt;

    protected PlatformAdmin() {}

    public PlatformAdmin(UUID userId, PlatformRole role, UUID grantedBy, Instant now) {
        this.userId = userId;
        this.role = role;
        this.grantedBy = grantedBy;
        this.grantedAt = now;
    }

    public UUID getUserId() { return userId; }
    public PlatformRole getRole() { return role; }
    public UUID getGrantedBy() { return grantedBy; }
    public Instant getGrantedAt() { return grantedAt; }
    public void setRole(PlatformRole role, UUID by, Instant now) { this.role = role; this.grantedBy = by; this.grantedAt = now; }
}
