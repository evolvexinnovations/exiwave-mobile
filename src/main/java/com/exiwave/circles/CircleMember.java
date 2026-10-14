package com.exiwave.circles;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "circle_member")
public class CircleMember {
    public enum Role { OWNER, MODERATOR, MEMBER }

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
    public boolean canModerate() { return role == Role.OWNER || role == Role.MODERATOR; }
    public void setRole(Role role) { this.role = role; }
    public void setState(String state, Instant now) { this.state = state; if ("ACTIVE".equals(state)) this.joinedAt = now; }
}
