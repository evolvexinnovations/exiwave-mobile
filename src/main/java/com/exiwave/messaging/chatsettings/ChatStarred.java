package com.exiwave.messaging.chatsettings;

import jakarta.persistence.*;

import java.io.Serializable;
import java.time.Instant;
import java.util.Objects;
import java.util.UUID;

/** A message the user starred (by its opaque clientMessageId; no content). */
@Entity
@Table(name = "chat_starred")
@IdClass(ChatStarred.Key.class)
public class ChatStarred {
    public static class Key implements Serializable {
        private UUID userId; private String conversationKey; private String messageId;
        public Key() {}
        public Key(UUID userId, String conversationKey, String messageId) { this.userId = userId; this.conversationKey = conversationKey; this.messageId = messageId; }
        @Override public boolean equals(Object o) { return o instanceof Key k && Objects.equals(userId, k.userId) && Objects.equals(conversationKey, k.conversationKey) && Objects.equals(messageId, k.messageId); }
        @Override public int hashCode() { return Objects.hash(userId, conversationKey, messageId); }
    }
    @Id @Column(name = "user_id") private UUID userId;
    @Id @Column(name = "conversation_key", length = 80) private String conversationKey;
    @Id @Column(name = "message_id", length = 80) private String messageId;
    @Column(name = "starred_at", nullable = false) private Instant starredAt;

    protected ChatStarred() {}
    public ChatStarred(UUID userId, String conversationKey, String messageId, Instant now) {
        this.userId = userId; this.conversationKey = conversationKey; this.messageId = messageId; this.starredAt = now;
    }
    public UUID getUserId() { return userId; }
    public String getConversationKey() { return conversationKey; }
    public String getMessageId() { return messageId; }
    public Instant getStarredAt() { return starredAt; }
}
