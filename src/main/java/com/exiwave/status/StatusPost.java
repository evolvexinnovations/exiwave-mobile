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
    /** The author's "Allow sharing" for this status (TC-253): enforced by the server when someone reshares it. */
    @Column(name = "allow_share", nullable = false)
    private boolean allowShare;
    /** A reshare: the ORIGINAL status it shows (no content/media of its own). */
    @Column(name = "reshare_of")
    private UUID reshareOf;
    @Column(name = "original_author_id")
    private UUID originalAuthorId;
    /** 6 Dec: posted for later and not announced yet (the go-live job announces it once it starts). */
    @Column(name = "go_live_pending", nullable = false)
    private boolean goLivePending;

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
    public boolean isAllowShare() { return allowShare; }
    public void setAllowShare(boolean on) { this.allowShare = on; }
    public UUID getReshareOf() { return reshareOf; }
    public UUID getOriginalAuthorId() { return originalAuthorId; }
    public boolean isReshare() { return reshareOf != null; }
    public void markReshareOf(StatusPost original) { this.reshareOf = original.getId(); this.originalAuthorId = original.getAuthorId(); }
    public boolean isGoLivePending() { return goLivePending; }
    public void markGoLivePending() { this.goLivePending = true; }
    /** Not deleted and not expired, whether or not it has started (a scheduled status, for its author). */
    public boolean isAliveForAuthor(Instant now) { return deletedAt == null && expiresAt.isAfter(now); }
    /** Live: not deleted, started (6 Dec: a scheduled status starts later) and not expired. */
    public boolean isVisible(Instant now) { return deletedAt == null && !createdAt.isAfter(now) && expiresAt.isAfter(now); }
    public void delete(Instant now) { this.deletedAt = now; this.ciphertext = new byte[0]; }
}
