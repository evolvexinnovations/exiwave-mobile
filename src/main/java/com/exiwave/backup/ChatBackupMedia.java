package com.exiwave.backup;

import jakarta.persistence.*;

import java.time.Instant;

/** One encrypted backup attachment, keyed by a client-chosen id. Contents are opaque to the server. */
@Entity
@Table(name = "chat_backup_media")
public class ChatBackupMedia {
    @EmbeddedId
    private ChatBackupMediaId id;
    @Column(nullable = false)
    private byte[] data;
    @Column(name = "size_bytes", nullable = false)
    private long sizeBytes;
    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    protected ChatBackupMedia() {}

    public ChatBackupMedia(ChatBackupMediaId id, byte[] data, Instant updatedAt) {
        this.id = id;
        this.data = data;
        this.sizeBytes = data.length;
        this.updatedAt = updatedAt;
    }

    public ChatBackupMediaId getId() { return id; }
    public byte[] getData() { return data; }
    public long getSizeBytes() { return sizeBytes; }
    public Instant getUpdatedAt() { return updatedAt; }

    public void replace(byte[] data, Instant updatedAt) {
        this.data = data;
        this.sizeBytes = data.length;
        this.updatedAt = updatedAt;
    }
}
