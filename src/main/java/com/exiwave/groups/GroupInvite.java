package com.exiwave.groups;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "group_invite")
public class GroupInvite {
    @Id
    private UUID id;
    @Column(name = "group_id", nullable = false)
    private UUID groupId;
    @Column(name = "inviter_id", nullable = false)
    private UUID inviterId;
    @Column(name = "invitee_id", nullable = false)
    private UUID inviteeId;
    @Column(nullable = false, length = 12)
    private String state = "PENDING";
    @Column(name = "created_at", nullable = false)
    private Instant createdAt;
    @Column(name = "expires_at", nullable = false)
    private Instant expiresAt;

    protected GroupInvite() {}

    public GroupInvite(UUID groupId, UUID inviterId, UUID inviteeId, Instant now, Instant expiresAt) {
        this.id = UUID.randomUUID();
        this.groupId = groupId;
        this.inviterId = inviterId;
        this.inviteeId = inviteeId;
        this.createdAt = now;
        this.expiresAt = expiresAt;
    }

    public UUID getId() { return id; }
    public UUID getGroupId() { return groupId; }
    public UUID getInviterId() { return inviterId; }
    public UUID getInviteeId() { return inviteeId; }
    public String getState() { return state; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getExpiresAt() { return expiresAt; }
    public boolean isPending(Instant now) { return "PENDING".equals(state) && expiresAt.isAfter(now); }
    public void setState(String state) { this.state = state; }
}
