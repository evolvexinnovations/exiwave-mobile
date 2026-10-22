package com.exiwave.groups;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

/**
 * A group's photo bytes. Kept in its own table so the (frequently-read) group queries don't drag the
 * image around; the cache-busting timestamp lives on {@link GroupChat#getAvatarUpdatedAt()}. Mirrors
 * {@code com.exiwave.identity.UserAvatar}.
 */
@Entity
@Table(name = "group_avatar")
public class GroupAvatar {
    @Id
    @Column(name = "group_id")
    private UUID groupId;
    @Column(name = "content_type", nullable = false, length = 100)
    private String contentType;
    @Column(nullable = false)
    private byte[] data;
    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    protected GroupAvatar() {}

    public GroupAvatar(UUID groupId, String contentType, byte[] data, Instant updatedAt) {
        this.groupId = groupId;
        this.contentType = contentType;
        this.data = data;
        this.updatedAt = updatedAt;
    }

    public UUID getGroupId() { return groupId; }
    public String getContentType() { return contentType; }
    public byte[] getData() { return data; }
    public Instant getUpdatedAt() { return updatedAt; }

    public void replace(String contentType, byte[] data, Instant updatedAt) {
        this.contentType = contentType;
        this.data = data;
        this.updatedAt = updatedAt;
    }
}
