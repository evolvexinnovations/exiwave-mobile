package com.exiwave.circles;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "circle_member")
public class CircleMember {
    /**
     * OWNER: everything. ADMIN: groups, community details, members, announcements. MODERATOR: limited —
     * invites and removes ordinary members, posts announcements. MEMBER: views and joins groups.
     */
    public enum Role { OWNER, ADMIN, MODERATOR, MEMBER }

    @Id
    private UUID id;
    @Column(name = "circle_id", nullable = false)
    private UUID circleId;
    @Column(name = "user_id", nullable = false)
    private UUID userId;
    @Enumerated(EnumType.STRING) @Column(nullable = false, length = 12)
    private Role role;
    @Column(nullable = false, length = 12)
    private String state = "ACTIVE";       // INVITED | ACTIVE | REMOVED
    @Column(name = "joined_at", nullable = false)
    private Instant joinedAt;
    /* 23 Dec (V107): who invited / added this person, when, and when they answered (My Invitations). */
    @Column(name = "invited_by") private UUID invitedBy;
    @Column(name = "invited_at") private Instant invitedAt;
    @Column(name = "decided_at") private Instant decidedAt;

    protected CircleMember() {}

    public CircleMember(UUID circleId, UUID userId, Role role, String state, Instant now) {
        this.id = UUID.randomUUID();
        this.circleId = circleId;
        this.userId = userId;
        this.role = role;
        this.state = state;
        this.joinedAt = now;
    }

    public UUID getId() { return id; }
    public UUID getCircleId() { return circleId; }
    public UUID getUserId() { return userId; }
    public Role getRole() { return role; }
    public String getState() { return state; }
    public Instant getJoinedAt() { return joinedAt; }
    public boolean isActive() { return "ACTIVE".equals(state); }
    /** Owner or admin: manages groups, the community's details and roles. */
    public boolean isAdmin() { return role == Role.OWNER || role == Role.ADMIN; }
    /** Community staff (owner, admins, moderators): sees all members, invites, posts announcements. */
    public boolean canModerate() { return isAdmin() || role == Role.MODERATOR; }
    /** 3 Dec: may this member create a group in the circle under its policy (ADMINS / MODERATORS / MEMBERS)? */
    public boolean mayCreateGroups(String policy) { return isActive() && mayCreateGroups(role, policy); }
    public static boolean mayCreateGroups(Role role, String policy) {
        if (role == null) return false;
        if (role == Role.OWNER || role == Role.ADMIN) return true;
        if ("MODERATORS".equals(policy)) return role == Role.MODERATOR;
        return "MEMBERS".equals(policy);
    }
    /** Rank for "who may act on whom": higher manages lower. */
    public int rank() { return switch (role) { case OWNER -> 3; case ADMIN -> 2; case MODERATOR -> 1; case MEMBER -> 0; }; }
    public void setRole(Role role) { this.role = role; }
    public UUID getInvitedBy() { return invitedBy; }
    public Instant getInvitedAt() { return invitedAt; }
    public Instant getDecidedAt() { return decidedAt; }
    public void markInvited(UUID by, Instant now) { this.invitedBy = by; this.invitedAt = now; this.decidedAt = null; }
    public void markDecided(Instant now) { this.decidedAt = now; }
    public void setState(String state, Instant now) { this.state = state; if ("ACTIVE".equals(state)) this.joinedAt = now; }
}
