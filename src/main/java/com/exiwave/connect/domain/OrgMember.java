package com.exiwave.connect.domain;

import com.exiwave.connect.domain.ConnectEnums.MemberStatus;
import com.exiwave.connect.domain.ConnectEnums.OrgRole;
import jakarta.persistence.*;

import java.io.Serializable;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "org_member")
@IdClass(OrgMember.Key.class)
public class OrgMember {
    @Id @Column(name = "org_id") private UUID orgId;
    @Id @Column(name = "user_id") private UUID userId;
    @Enumerated(EnumType.STRING) @Column(nullable = false, length = 16) private OrgRole role;
    @Enumerated(EnumType.STRING) @Column(nullable = false, length = 16) private MemberStatus status;
    @Column(name = "added_by") private UUID addedBy;
    @Column(name = "created_at", nullable = false) private Instant createdAt;
    @Column(name = "updated_at", nullable = false) private Instant updatedAt;

    protected OrgMember() {}

    public OrgMember(UUID orgId, UUID userId, OrgRole role, UUID addedBy, Instant now) {
        this.orgId = orgId;
        this.userId = userId;
        this.role = role;
        this.status = MemberStatus.ACTIVE;
        this.addedBy = addedBy;
        this.createdAt = now;
        this.updatedAt = now;
    }

    public UUID getOrgId() { return orgId; }
    public UUID getUserId() { return userId; }
    public OrgRole getRole() { return role; }
    public MemberStatus getStatus() { return status; }
    public UUID getAddedBy() { return addedBy; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }
    public boolean isActive() { return status == MemberStatus.ACTIVE; }

    public void setRole(OrgRole role, Instant now) { this.role = role; this.updatedAt = now; }
    public void revoke(Instant now) { this.status = MemberStatus.REVOKED; this.updatedAt = now; }
    public void reactivate(OrgRole role, UUID by, Instant now) { this.status = MemberStatus.ACTIVE; this.role = role; this.addedBy = by; this.updatedAt = now; }

    public static class Key implements Serializable {
        private UUID orgId;
        private UUID userId;
        public Key() {}
        public Key(UUID orgId, UUID userId) { this.orgId = orgId; this.userId = userId; }
        @Override public boolean equals(Object o) { return o instanceof Key k && k.orgId.equals(orgId) && k.userId.equals(userId); }
        @Override public int hashCode() { return orgId.hashCode() * 31 + userId.hashCode(); }
    }
}
