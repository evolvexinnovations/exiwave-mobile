package com.exiwave.calls.link;

import jakarta.persistence.*;

import java.io.Serializable;
import java.time.Instant;
import java.util.Objects;
import java.util.UUID;

/** A call link (WhatsApp): anyone with the link can join the call; can be scheduled for later. */
@Entity
@Table(name = "call_link")
public class CallLink {
    @Id private UUID id;
    @Column(nullable = false, unique = true, length = 40) private String token;
    @Column(name = "creator_id", nullable = false) private UUID creatorId;
    @Column(nullable = false, length = 8) private String media;
    @Column(nullable = false, length = 120) private String title = "";
    @Column(name = "scheduled_at") private Instant scheduledAt;
    @Column(name = "created_at", nullable = false) private Instant createdAt;
    @Column(name = "revoked_at") private Instant revokedAt;

    protected CallLink() {}

    public CallLink(String token, UUID creatorId, String media, String title, Instant scheduledAt, Instant now) {
        this.id = UUID.randomUUID();
        this.token = token;
        this.creatorId = creatorId;
        this.media = media;
        this.title = title == null ? "" : title;
        this.scheduledAt = scheduledAt;
        this.createdAt = now;
    }

    public UUID getId() { return id; }
    public String getToken() { return token; }
    public UUID getCreatorId() { return creatorId; }
    public String getMedia() { return media; }
    public String getTitle() { return title; }
    public Instant getScheduledAt() { return scheduledAt; }
    public Instant getCreatedAt() { return createdAt; }
    public boolean isRevoked() { return revokedAt != null; }
    public void revoke(Instant now) { this.revokedAt = now; }

    @Entity(name = "CallLinkPresence")
    @Table(name = "call_link_presence")
    @IdClass(PresenceKey.class)
    public static class Presence {
        @Id @Column(name = "link_id") private UUID linkId;
        @Id @Column(name = "user_id") private UUID userId;
        @Column(name = "joined_at", nullable = false) private Instant joinedAt;
        @Column(name = "left_at") private Instant leftAt;
        protected Presence() {}
        public Presence(UUID linkId, UUID userId, Instant now) { this.linkId = linkId; this.userId = userId; this.joinedAt = now; }
        public UUID getLinkId() { return linkId; }
        public UUID getUserId() { return userId; }
        public Instant getJoinedAt() { return joinedAt; }
        public Instant getLeftAt() { return leftAt; }
        public void join(Instant now) { this.joinedAt = now; this.leftAt = null; }
        public void leave(Instant now) { this.leftAt = now; }
    }

    public static class PresenceKey implements Serializable {
        public UUID linkId;
        public UUID userId;
        public PresenceKey() {}
        public PresenceKey(UUID linkId, UUID userId) { this.linkId = linkId; this.userId = userId; }
        @Override public boolean equals(Object o) { return o instanceof PresenceKey k && Objects.equals(linkId, k.linkId) && Objects.equals(userId, k.userId); }
        @Override public int hashCode() { return Objects.hash(linkId, userId); }
    }
}
