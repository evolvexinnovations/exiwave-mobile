package com.exiwave.groups;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "group_member")
public class GroupMember {
    public enum Role { OWNER, ADMIN, MEMBER }

    @Id
    private UUID id;
    @Column(name = "group_id", nullable = false)
    private UUID groupId;
    @Column(name = "user_id", nullable = false)
    private UUID userId;
    @Enumerated(EnumType.STRING) @Column(nullable = false, length = 8)
    private Role role;
    @Column(name = "added_by")
    private UUID addedBy;
    @Column(name = "joined_at", nullable = false)
    private Instant joinedAt;

    protected GroupMember() {}

    public GroupMember(UUID groupId, UUID userId, Role role, UUID addedBy, Instant now) {
        this.id = UUID.randomUUID();
        this.groupId = groupId;
        this.userId = userId;
        this.role = role;
        this.addedBy = addedBy;
        this.joinedAt = now;
    }

    public UUID getId() { return id; }
    public UUID getGroupId() { return groupId; }
    public UUID getUserId() { return userId; }
    public Role getRole() { return role; }
    public UUID getAddedBy() { return addedBy; }
    public Instant getJoinedAt() { return joinedAt; }
    public boolean isAdmin() { return role == Role.OWNER || role == Role.ADMIN; }
    public void setRole(Role role) { this.role = role; }
}
