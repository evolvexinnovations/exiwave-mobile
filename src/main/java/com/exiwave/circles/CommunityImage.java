package com.exiwave.circles;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.IdClass;
import jakarta.persistence.Table;

import java.io.Serializable;
import java.time.Instant;
import java.util.Objects;
import java.util.UUID;

/** A community's profile image (AVATAR) or cover banner (COVER). Bytes are loaded only when served. */
@Entity
@Table(name = "community_image")
@IdClass(CommunityImage.Key.class)
public class CommunityImage {
    @Id @Column(name = "community_id") private UUID communityId;
    @Id @Column(name = "kind", length = 8) private String kind;
    @Column(name = "content_type", nullable = false, length = 100) private String contentType;
    @Column(nullable = false) private byte[] data;
    @Column(name = "updated_at", nullable = false) private Instant updatedAt;

    protected CommunityImage() {}

    public CommunityImage(UUID communityId, String kind, String contentType, byte[] data, Instant now) {
        this.communityId = communityId;
        this.kind = kind;
        this.contentType = contentType;
        this.data = data;
        this.updatedAt = now;
    }

    public UUID getCommunityId() { return communityId; }
    public String getKind() { return kind; }
    public String getContentType() { return contentType; }
    public byte[] getData() { return data; }
    public Instant getUpdatedAt() { return updatedAt; }
    public void replace(String contentType, byte[] data, Instant now) { this.contentType = contentType; this.data = data; this.updatedAt = now; }

    public static class Key implements Serializable {
        private UUID communityId;
        private String kind;
        public Key() {}
        public Key(UUID communityId, String kind) { this.communityId = communityId; this.kind = kind; }
        @Override public boolean equals(Object o) { return o instanceof Key k && Objects.equals(communityId, k.communityId) && Objects.equals(kind, k.kind); }
        @Override public int hashCode() { return Objects.hash(communityId, kind); }
    }
}
