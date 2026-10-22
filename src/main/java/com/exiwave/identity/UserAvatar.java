package com.exiwave.identity;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

/**
 * A user's profile photo bytes. Kept in its own table so the (frequently-read) profile queries don't
 * drag the image around; the cache-busting timestamp lives on {@link User#getAvatarUpdatedAt()}.
 * Database-backed for simplicity; an S3 bucket is the documented scale-up path.
 */
@Entity
@Table(name = "user_avatar")
public class UserAvatar {
    @Id
    @Column(name = "user_id")
    private UUID userId;
    @Column(name = "content_type", nullable = false, length = 100)
    private String contentType;
    @Column(nullable = false)
    private byte[] data;
    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    protected UserAvatar() {}

    public UserAvatar(UUID userId, String contentType, byte[] data, Instant updatedAt) {
        this.userId = userId;
        this.contentType = contentType;
        this.data = data;
        this.updatedAt = updatedAt;
    }

    public UUID getUserId() { return userId; }
    public String getContentType() { return contentType; }
    public byte[] getData() { return data; }
    public Instant getUpdatedAt() { return updatedAt; }

    public void replace(String contentType, byte[] data, Instant updatedAt) {
        this.contentType = contentType;
        this.data = data;
        this.updatedAt = updatedAt;
    }
}
