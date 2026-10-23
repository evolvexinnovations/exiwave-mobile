package com.exiwave.backup;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

/**
 * A user's encrypted chat-backup manifest (messages + index). Encrypted on the device with a key the
 * server never sees; the server stores and returns the bytes verbatim for the owner only.
 * Database-backed for simplicity; an S3 bucket is the documented scale-up path.
 */
@Entity
@Table(name = "chat_backup")
public class ChatBackup {
    @Id
    @Column(name = "user_id")
    private UUID userId;
    @Column(name = "content_type", nullable = false, length = 100)
    private String contentType;
    @Column(nullable = false)
    private byte[] data;
    @Column(name = "size_bytes", nullable = false)
    private long sizeBytes;
    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    protected ChatBackup() {}

    public ChatBackup(UUID userId, String contentType, byte[] data, Instant updatedAt) {
        this.userId = userId;
        this.contentType = contentType;
        this.data = data;
        this.sizeBytes = data.length;
        this.updatedAt = updatedAt;
    }

    public UUID getUserId() { return userId; }
    public String getContentType() { return contentType; }
    public byte[] getData() { return data; }
    public long getSizeBytes() { return sizeBytes; }
    public Instant getUpdatedAt() { return updatedAt; }

    public void replace(String contentType, byte[] data, Instant updatedAt) {
        this.contentType = contentType;
        this.data = data;
        this.sizeBytes = data.length;
        this.updatedAt = updatedAt;
    }
}
