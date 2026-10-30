package com.exiwave.messaging.chatsettings;

import jakarta.persistence.*;

import java.io.Serializable;
import java.time.Instant;
import java.util.Objects;
import java.util.UUID;

/** One user's settings for one conversation, shared by all of that user's devices. */
@Entity
@Table(name = "chat_setting")
@IdClass(ChatSetting.Key.class)
public class ChatSetting {
    public static class Key implements Serializable {
        private UUID userId; private String conversationKey;
        public Key() {}
        public Key(UUID userId, String conversationKey) { this.userId = userId; this.conversationKey = conversationKey; }
        @Override public boolean equals(Object o) { return o instanceof Key k && Objects.equals(userId, k.userId) && Objects.equals(conversationKey, k.conversationKey); }
        @Override public int hashCode() { return Objects.hash(userId, conversationKey); }
    }

    @Id @Column(name = "user_id") private UUID userId;
    @Id @Column(name = "conversation_key", length = 80) private String conversationKey;
    @Column(name = "pinned_at") private Instant pinnedAt;
    @Column(name = "archived", nullable = false) private boolean archived;
    @Column(name = "favourite", nullable = false) private boolean favourite;
    @Column(name = "marked_unread", nullable = false) private boolean markedUnread;
    @Column(name = "muted_until") private Long mutedUntil;
    @Column(name = "cleared_at") private Instant clearedAt;
    @Column(name = "deleted_at") private Instant deletedAt;
    @Column(name = "version", nullable = false) private long version;
    @Column(name = "updated_at", nullable = false) private Instant updatedAt;

    protected ChatSetting() {}
    public ChatSetting(UUID userId, String conversationKey, Instant now) {
        this.userId = userId; this.conversationKey = conversationKey; this.updatedAt = now; this.version = 0;
    }

    public UUID getUserId() { return userId; }
    public String getConversationKey() { return conversationKey; }
    public Instant getPinnedAt() { return pinnedAt; }
    public boolean isPinned() { return pinnedAt != null; }
    public boolean isArchived() { return archived; }
    public boolean isFavourite() { return favourite; }
    public boolean isMarkedUnread() { return markedUnread; }
    public Long getMutedUntil() { return mutedUntil; }
    public Instant getClearedAt() { return clearedAt; }
    public Instant getDeletedAt() { return deletedAt; }
    public long getVersion() { return version; }
    public Instant getUpdatedAt() { return updatedAt; }

    void setPinned(boolean on, Instant now) { this.pinnedAt = on ? (pinnedAt != null ? pinnedAt : now) : null; if (on) this.archived = false; }
    void setArchived(boolean on) { this.archived = on; if (on) this.pinnedAt = null; }
    void setFavourite(boolean on) { this.favourite = on; }
    void setMarkedUnread(boolean on) { this.markedUnread = on; }
    void setMutedUntil(Long until) { this.mutedUntil = until; }
    /** Clear points only move forward, so a stale device can't bring cleared messages back. */
    void clearUpTo(Instant at) { if (clearedAt == null || at.isAfter(clearedAt)) this.clearedAt = at; }
    void delete(Instant at) {
        clearUpTo(at);
        if (deletedAt == null || at.isAfter(deletedAt)) this.deletedAt = at;
        this.pinnedAt = null; this.archived = false; this.favourite = false; this.markedUnread = false;
    }
    void touch(Instant now) { this.version++; this.updatedAt = now; }
}
