package com.exiwave.channels;

import jakarta.persistence.*;

import java.io.Serializable;
import java.time.Instant;
import java.util.Objects;
import java.util.UUID;

/** Admins, followers, posts and reactions of a channel. */
public final class ChannelEntities {
    private ChannelEntities() {}

    public static class MemberKey implements Serializable {
        public UUID channelId;
        public UUID userId;
        public MemberKey() {}
        public MemberKey(UUID channelId, UUID userId) { this.channelId = channelId; this.userId = userId; }
        @Override public boolean equals(Object o) { return o instanceof MemberKey k && Objects.equals(channelId, k.channelId) && Objects.equals(userId, k.userId); }
        @Override public int hashCode() { return Objects.hash(channelId, userId); }
    }

    @Entity(name = "ChannelAdmin")
    @Table(name = "channel_admin")
    @IdClass(MemberKey.class)
    public static class Admin {
        @Id @Column(name = "channel_id") public UUID channelId;
        @Id @Column(name = "user_id") public UUID userId;
        @Column(nullable = false, length = 8) public String role;
        @Column(name = "added_at", nullable = false) public Instant addedAt;
        protected Admin() {}
        public Admin(UUID channelId, UUID userId, String role, Instant now) { this.channelId = channelId; this.userId = userId; this.role = role; this.addedAt = now; }
    }

    @Entity(name = "ChannelFollow")
    @Table(name = "channel_follow")
    @IdClass(MemberKey.class)
    public static class Follow {
        @Id @Column(name = "channel_id") public UUID channelId;
        @Id @Column(name = "user_id") public UUID userId;
        @Column(nullable = false) public boolean muted;
        @Column(name = "followed_at", nullable = false) public Instant followedAt;
        protected Follow() {}
        public Follow(UUID channelId, UUID userId, Instant now) { this.channelId = channelId; this.userId = userId; this.followedAt = now; }
    }

    @Entity(name = "ChannelPost")
    @Table(name = "channel_post")
    public static class Post {
        @Id public UUID id;
        @Column(name = "channel_id", nullable = false) public UUID channelId;
        @Column(name = "author_id", nullable = false) public UUID authorId;
        @Column(nullable = false, length = 4000) public String text = "";
        @Column(name = "link_url", length = 1000) public String linkUrl;
        @Column(name = "image_type", length = 100) public String imageType;
        @Basic(fetch = FetchType.LAZY) @Column(name = "image_data") public byte[] imageData;
        /** 11 Dec (V97): the official account's image/video as a public https link (announcements only). */
        @Column(name = "media_url", length = 1000) public String mediaUrl;
        @Column(name = "media_type", length = 10) public String mediaType;
        /** 30 Dec (V115, tester row 36): a file or voice message on the update. */
        @Column(name = "file_name", length = 200) public String fileName;
        @Column(name = "file_type", length = 100) public String fileType;
        @Column(name = "file_size") public Integer fileSize;
        @Column(name = "duration_ms") public Integer durationMs;
        @Basic(fetch = FetchType.LAZY) @Column(name = "file_data") public byte[] fileData;
        @Column(name = "created_at", nullable = false) public Instant createdAt;
        @Column(name = "edited_at") public Instant editedAt;
        @Column(name = "deleted_at") public Instant deletedAt;
        /** 30 Dec (V118, tester row 52): a Poll / Quiz / Question as JSON (type, question, options, multi, correct). */
        @Column(name = "poll_json") public String pollJson;
        protected Post() {}
        public Post(UUID channelId, UUID authorId, String text, String linkUrl, Instant now) {
            this.id = UUID.randomUUID(); this.channelId = channelId; this.authorId = authorId; this.text = text == null ? "" : text; this.linkUrl = linkUrl; this.createdAt = now;
        }
    }

    public static class ReactionKey implements Serializable {
        public UUID postId;
        public UUID userId;
        public ReactionKey() {}
        @Override public boolean equals(Object o) { return o instanceof ReactionKey k && Objects.equals(postId, k.postId) && Objects.equals(userId, k.userId); }
        @Override public int hashCode() { return Objects.hash(postId, userId); }
    }

    @Entity(name = "ChannelReaction")
    @Table(name = "channel_reaction")
    @IdClass(ReactionKey.class)
    public static class Reaction {
        @Id @Column(name = "post_id") public UUID postId;
        @Id @Column(name = "user_id") public UUID userId;
        @Column(nullable = false, length = 16) public String emoji;
        @Column(name = "created_at", nullable = false) public Instant createdAt;
        protected Reaction() {}
        public Reaction(UUID postId, UUID userId, String emoji, Instant now) { this.postId = postId; this.userId = userId; this.emoji = emoji; this.createdAt = now; }
    }
}
