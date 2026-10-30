package com.exiwave.groups;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

/** Someone asked to join through the group's link while "Approve new members" is on. */
@Entity
@Table(name = "group_join_request")
public class GroupJoinRequest {
    @Id
    private UUID id;
    @Column(name = "group_id", nullable = false)
    private UUID groupId;
    @Column(name = "user_id", nullable = false)
    private UUID userId;
    @Column(nullable = false, length = 12)
    private String state = "PENDING";
    @Column(name = "created_at", nullable = false)
    private Instant createdAt;
    @Column(name = "decided_by")
    private UUID decidedBy;
    @Column(name = "decided_at")
    private Instant decidedAt;

    protected GroupJoinRequest() {}

    public GroupJoinRequest(UUID groupId, UUID userId, Instant now) {
        this.id = UUID.randomUUID();
        this.groupId = groupId;
        this.userId = userId;
        this.createdAt = now;
    }

    public UUID getId() { return id; }
    public UUID getGroupId() { return groupId; }
    public UUID getUserId() { return userId; }
    public String getState() { return state; }
    public Instant getCreatedAt() { return createdAt; }
    public boolean isPending() { return "PENDING".equals(state); }
    public void decide(String state, UUID by, Instant now) { this.state = state; this.decidedBy = by; this.decidedAt = now; }
}
