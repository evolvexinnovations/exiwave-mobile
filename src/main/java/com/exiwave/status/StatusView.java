package com.exiwave.status;

import jakarta.persistence.*;

import java.io.Serializable;
import java.time.Instant;
import java.util.Objects;
import java.util.UUID;

@Entity
@Table(name = "status_view")
@IdClass(StatusView.Key.class)
public class StatusView {
    @Id @Column(name = "status_id") private UUID statusId;
    @Id @Column(name = "viewer_id") private UUID viewerId;
    @Column(name = "viewed_at", nullable = false) private Instant viewedAt;

    protected StatusView() {}
    public StatusView(UUID statusId, UUID viewerId, Instant viewedAt) { this.statusId = statusId; this.viewerId = viewerId; this.viewedAt = viewedAt; }
    public UUID getStatusId() { return statusId; }
    public UUID getViewerId() { return viewerId; }
    public Instant getViewedAt() { return viewedAt; }

    public static class Key implements Serializable {
        private UUID statusId;
        private UUID viewerId;
        public Key() {}
        public Key(UUID statusId, UUID viewerId) { this.statusId = statusId; this.viewerId = viewerId; }
        @Override public boolean equals(Object o) { return o instanceof Key k && Objects.equals(statusId, k.statusId) && Objects.equals(viewerId, k.viewerId); }
        @Override public int hashCode() { return Objects.hash(statusId, viewerId); }
    }
}
