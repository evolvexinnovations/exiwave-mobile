package com.exiwave.connect.domain;

import com.exiwave.connect.domain.ConnectEnums.InvitationStatus;
import com.exiwave.connect.domain.ConnectEnums.OrgRole;
import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

/** Invitation addressed to a phone number (stored as the same peppered hash identity uses). */
@Entity
@Table(name = "org_invitation")
public class OrgInvitation {
    @Id private UUID id;
    @Column(name = "org_id", nullable = false) private UUID orgId;
    @Column(name = "phone_hash", nullable = false, length = 64) private String phoneHash;
    @Column(name = "phone_hint", nullable = false, length = 8) private String phoneHint;
    @Enumerated(EnumType.STRING) @Column(nullable = false, length = 16) private OrgRole role;
    @Enumerated(EnumType.STRING) @Column(nullable = false, length = 16) private InvitationStatus status;
    @Column(name = "invited_by") private UUID invitedBy;
    @Column(name = "created_at", nullable = false) private Instant createdAt;
    @Column(name = "expires_at", nullable = false) private Instant expiresAt;
    @Column(name = "accepted_at") private Instant acceptedAt;

    protected OrgInvitation() {}

    public OrgInvitation(UUID orgId, String phoneHash, String phoneHint, OrgRole role, UUID invitedBy, Instant now, Instant expiresAt) {
        this.id = UUID.randomUUID();
        this.orgId = orgId;
        this.phoneHash = phoneHash;
        this.phoneHint = phoneHint;
        this.role = role;
        this.status = InvitationStatus.PENDING;
        this.invitedBy = invitedBy;
        this.createdAt = now;
        this.expiresAt = expiresAt;
    }

    public UUID getId() { return id; }
    public UUID getOrgId() { return orgId; }
    public String getPhoneHash() { return phoneHash; }
    public String getPhoneHint() { return phoneHint; }
    public OrgRole getRole() { return role; }
    public InvitationStatus getStatus() { return status; }
    public UUID getInvitedBy() { return invitedBy; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getExpiresAt() { return expiresAt; }
    public Instant getAcceptedAt() { return acceptedAt; }

    public boolean isPending(Instant now) { return status == InvitationStatus.PENDING && expiresAt.isAfter(now); }
    public void accept(Instant now) { this.status = InvitationStatus.ACCEPTED; this.acceptedAt = now; }
    public void revoke() { this.status = InvitationStatus.REVOKED; }
    public void expire() { this.status = InvitationStatus.EXPIRED; }
}
