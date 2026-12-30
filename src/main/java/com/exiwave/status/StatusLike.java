package com.exiwave.status;

import jakarta.persistence.*;

import java.io.Serializable;
import java.time.Instant;
import java.util.Objects;
import java.util.UUID;

/** One person's like on a status. Visible to the status author only (as part of their viewer list). */
@Entity
@Table(name = "status_like")
@IdClass(StatusLike.Key.class)
public class StatusLike {
    @Id @Column(name = "status_id") private UUID statusId;
    @Id @Column(name = "user_id") private UUID userId;
    @Column(name = "liked_at", nullable = false) private Instant likedAt;
    /** 30 Dec: the emoji reaction, or null for the classic heart. */
    @Column(name = "emoji", length = 32) private String emoji;
    public StatusLike(UUID statusId, UUID userId, Instant likedAt, String emoji) { this(statusId, userId, likedAt); this.emoji = emoji; }

    protected StatusLike() {}
    public StatusLike(UUID statusId, UUID userId, Instant likedAt) { this.statusId = statusId; this.userId = userId; this.likedAt = likedAt; }
    public UUID getStatusId() { return statusId; }
    public UUID getUserId() { return userId; }
    public Instant getLikedAt() { return likedAt; }
    public String getEmoji() { return emoji; }

    public static class Key implements Serializable {
        private UUID statusId;
        private UUID userId;
        public Key() {}
        public Key(UUID statusId, UUID userId) { this.statusId = statusId; this.userId = userId; }
        @Override public boolean equals(Object o) { return o instanceof Key k && Objects.equals(statusId, k.statusId) && Objects.equals(userId, k.userId); }
        @Override public int hashCode() { return Objects.hash(statusId, userId); }
    }
}
