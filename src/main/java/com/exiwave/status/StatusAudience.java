package com.exiwave.status;

import jakarta.persistence.*;

import java.io.Serializable;
import java.util.Objects;
import java.util.UUID;

@Entity
@Table(name = "status_audience")
@IdClass(StatusAudience.Key.class)
public class StatusAudience {
    @Id @Column(name = "status_id") private UUID statusId;
    @Id @Column(name = "user_id") private UUID userId;

    protected StatusAudience() {}
    public StatusAudience(UUID statusId, UUID userId) { this.statusId = statusId; this.userId = userId; }
    public UUID getStatusId() { return statusId; }
    public UUID getUserId() { return userId; }

    public static class Key implements Serializable {
        private UUID statusId;
        private UUID userId;
        public Key() {}
        public Key(UUID statusId, UUID userId) { this.statusId = statusId; this.userId = userId; }
        @Override public boolean equals(Object o) { return o instanceof Key k && Objects.equals(statusId, k.statusId) && Objects.equals(userId, k.userId); }
        @Override public int hashCode() { return Objects.hash(statusId, userId); }
    }
}
