package com.exiwave.channels;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

/** A WhatsApp-style Channel: admins post, followers read and react. Public by design (not E2E). */
@Entity
@Table(name = "channel")
public class Channel {
    @Id private UUID id;
    @Column(nullable = false, length = 100) private String name;
    @Column(nullable = false, length = 500) private String description = "";
    @Column(name = "owner_id", nullable = false) private UUID ownerId;
    @Column(nullable = false) private boolean verified;
    @Column(name = "avatar_updated_at") private Instant avatarUpdatedAt;
    @Column(name = "created_at", nullable = false) private Instant createdAt;
    @Column(name = "updated_at", nullable = false) private Instant updatedAt;
    @Column(name = "deleted_at") private Instant deletedAt;
    /** Set when ExiWave took the channel down (Admin Console): hidden like a deleted channel, and the owner can't reopen it. */
    @Column(name = "taken_down_at") private Instant takenDownAt;
    /* 3 Dec: whose badge a verified channel carries, when and by which reviewer. */
    @Column(name = "verified_org_name", length = 120) private String verifiedOrgName;
    @Column(name = "verified_at") private Instant verifiedAt;
    @Column(name = "verified_by") private UUID verifiedBy;

    protected Channel() {}

    public Channel(String name, String description, UUID ownerId, Instant now) {
        this.id = UUID.randomUUID();
        this.name = name;
        this.description = description == null ? "" : description;
        this.ownerId = ownerId;
        this.createdAt = now;
        this.updatedAt = now;
    }

    public UUID getId() { return id; }
    public String getName() { return name; }
    public String getDescription() { return description; }
    public UUID getOwnerId() { return ownerId; }
    public boolean isVerified() { return verified; }
    public Instant getAvatarUpdatedAt() { return avatarUpdatedAt; }
    public Instant getCreatedAt() { return createdAt; }
    public boolean isDeleted() { return deletedAt != null; }
    public void update(String name, String description, Instant now) {
        if (name != null) this.name = name;
        if (description != null) this.description = description;
        this.updatedAt = now;
    }
    public void markAvatar(Instant now) { this.avatarUpdatedAt = now; this.updatedAt = now; }
    public void delete(Instant now) { this.deletedAt = now; this.updatedAt = now; }
    /** Reopen a deleted (closed) channel: public again, posts and followers as they were. */
    public void reopen(Instant now) { this.deletedAt = null; this.updatedAt = now; }
    public Instant getDeletedAt() { return deletedAt; }
    public boolean isTakenDown() { return takenDownAt != null; }
    public String getVerifiedOrgName() { return verifiedOrgName; }
    public Instant getVerifiedAt() { return verifiedAt; }
    public void verify(String orgName, UUID reviewer, Instant now) { this.verified = true; this.verifiedOrgName = orgName; this.verifiedAt = now; this.verifiedBy = reviewer; this.updatedAt = now; }
    public void unverify(Instant now) { this.verified = false; this.verifiedOrgName = null; this.verifiedAt = null; this.verifiedBy = null; this.updatedAt = now; }
}
