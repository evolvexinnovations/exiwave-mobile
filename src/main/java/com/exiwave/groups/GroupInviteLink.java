package com.exiwave.groups;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

/** The one live invite link of a group ("chat.exiwave.org/g/<token>"). Resetting replaces the token. */
@Entity
@Table(name = "group_invite_link")
public class GroupInviteLink {
    @Id
    @Column(name = "group_id")
    private UUID groupId;
    @Column(nullable = false, unique = true, length = 40)
    private String token;
    @Column(name = "created_by", nullable = false)
    private UUID createdBy;
    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    protected GroupInviteLink() {}

    public GroupInviteLink(UUID groupId, String token, UUID createdBy, Instant now) {
        this.groupId = groupId;
        this.token = token;
        this.createdBy = createdBy;
        this.createdAt = now;
    }

    public UUID getGroupId() { return groupId; }
    public String getToken() { return token; }
    public UUID getCreatedBy() { return createdBy; }
    public Instant getCreatedAt() { return createdAt; }
    public void reset(String token, UUID by, Instant now) { this.token = token; this.createdBy = by; this.createdAt = now; }
}
