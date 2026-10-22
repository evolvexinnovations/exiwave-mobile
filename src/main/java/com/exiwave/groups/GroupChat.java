package com.exiwave.groups;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "group_chat")
public class GroupChat {
    @Id
    private UUID id;
    @Column(nullable = false, length = 100)
    private String name;
    @Column(nullable = false, length = 500)
    private String description = "";
    @Column(name = "created_by", nullable = false)
    private UUID createdBy;
    @Column(name = "only_admins_post", nullable = false)
    private boolean onlyAdminsPost;
    @Column(name = "only_admins_invite", nullable = false)
    private boolean onlyAdminsInvite;
    @Column(name = "created_at", nullable = false)
    private Instant createdAt;
    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;
    @Column(name = "deleted_at")
    private Instant deletedAt;
    @Column(name = "avatar_updated_at")
    private Instant avatarUpdatedAt;
    @Version
    private long version;

    protected GroupChat() {}

    public GroupChat(String name, String description, UUID createdBy, Instant now) {
        this.id = UUID.randomUUID();
        this.name = name;
        this.description = description == null ? "" : description;
        this.createdBy = createdBy;
        this.createdAt = now;
        this.updatedAt = now;
    }

    public UUID getId() { return id; }
    public String getName() { return name; }
    public String getDescription() { return description; }
    public UUID getCreatedBy() { return createdBy; }
    public boolean isOnlyAdminsPost() { return onlyAdminsPost; }
    public boolean isOnlyAdminsInvite() { return onlyAdminsInvite; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }
    public Instant getDeletedAt() { return deletedAt; }
    public Instant getAvatarUpdatedAt() { return avatarUpdatedAt; }
    public long getVersion() { return version; }
    public boolean isDeleted() { return deletedAt != null; }

    public void markAvatar(Instant now) { this.avatarUpdatedAt = now; this.updatedAt = now; }
    public void clearAvatar(Instant now) { this.avatarUpdatedAt = null; this.updatedAt = now; }

    public void update(String name, String description, Boolean onlyAdminsPost, Boolean onlyAdminsInvite, Instant now) {
        if (name != null) this.name = name;
        if (description != null) this.description = description;
        if (onlyAdminsPost != null) this.onlyAdminsPost = onlyAdminsPost;
        if (onlyAdminsInvite != null) this.onlyAdminsInvite = onlyAdminsInvite;
        this.updatedAt = now;
    }
    public void delete(Instant now) { this.deletedAt = now; this.updatedAt = now; }
}
