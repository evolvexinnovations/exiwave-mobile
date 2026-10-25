package com.exiwave.status;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

/** Ephemeral status: opaque ciphertext, hard expiry, audience list. Deleted by the retention job. */
@Entity
@Table(name = "status_post")
public class StatusPost {
    @Id
    private UUID id;
    @Column(name = "author_id", nullable = false)
    private UUID authorId;
    @Column(name = "content_type", nullable = false, length = 32)
    private String contentType;
    @Column(nullable = false)
    private byte[] ciphertext;
    @Column(nullable = false, length = 16)
    private String audience;       // CONTACTS | SELECTED | CONTACTS_EXCEPT
    @Column(name = "created_at", nullable = false)
    private Instant createdAt;
    @Column(name = "expires_at", nullable = false)
    private Instant expiresAt;
    @Column(name = "deleted_at")
    private Instant deletedAt;
    /** Optional relay transfer carrying this status' encrypted photo/video (purpose STATUS, pinned to this post). */
    @Column(name = "media_transfer_id")
    private UUID mediaTransferId;

    protected StatusPost() {}

    public StatusPost(UUID authorId, String contentType, byte[] ciphertext, String audience, Instant now, Instant expiresAt) {
        this.id = UUID.randomUUID();
        this.authorId = authorId;
        this.contentType = contentType;
        this.ciphertext = ciphertext;
        this.audience = audience;
        this.createdAt = now;
        this.expiresAt = expiresAt;
    }

    public UUID getId() { return id; }
    public UUID getAuthorId() { return authorId; }
    public String getContentType() { return contentType; }
    public byte[] getCiphertext() { return ciphertext; }
    public String getAudience() { return audience; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getExpiresAt() { return expiresAt; }
    public UUID getMediaTransferId() { return mediaTransferId; }
    public void attachMedia(UUID transferId) { this.mediaTransferId = transferId; }
    public boolean isVisible(Instant now) { return deletedAt == null && expiresAt.isAfter(now); }
    public void delete(Instant now) { this.deletedAt = now; this.ciphertext = new byte[0]; }
}
