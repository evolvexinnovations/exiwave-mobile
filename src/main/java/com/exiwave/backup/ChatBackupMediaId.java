package com.exiwave.backup;

import jakarta.persistence.Column;
import jakarta.persistence.Embeddable;

import java.io.Serializable;
import java.util.Objects;
import java.util.UUID;

/** Composite key: the owner plus a client-chosen media id (unique per user only). */
@Embeddable
public class ChatBackupMediaId implements Serializable {
    @Column(name = "user_id", nullable = false)
    private UUID userId;
    @Column(name = "media_id", nullable = false, length = 128)
    private String mediaId;

    protected ChatBackupMediaId() {}

    public ChatBackupMediaId(UUID userId, String mediaId) {
        this.userId = userId;
        this.mediaId = mediaId;
    }

    public UUID getUserId() { return userId; }
    public String getMediaId() { return mediaId; }

    @Override
    public boolean equals(Object o) {
        if (this == o) return true;
        if (!(o instanceof ChatBackupMediaId that)) return false;
        return Objects.equals(userId, that.userId) && Objects.equals(mediaId, that.mediaId);
    }

    @Override
    public int hashCode() { return Objects.hash(userId, mediaId); }
}
