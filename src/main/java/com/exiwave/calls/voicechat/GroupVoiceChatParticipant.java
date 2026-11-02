package com.exiwave.calls.voicechat;

import jakarta.persistence.*;

import java.io.Serializable;
import java.time.Instant;
import java.util.Objects;
import java.util.UUID;

/** Someone currently in a voice chat (the row is deleted when they leave). */
@Entity
@Table(name = "group_voice_chat_participant")
@IdClass(GroupVoiceChatParticipant.Key.class)
public class GroupVoiceChatParticipant {
    public static class Key implements Serializable {
        private UUID chatId; private UUID userId;
        public Key() {}
        public Key(UUID chatId, UUID userId) { this.chatId = chatId; this.userId = userId; }
        @Override public boolean equals(Object o) { return o instanceof Key k && Objects.equals(chatId, k.chatId) && Objects.equals(userId, k.userId); }
        @Override public int hashCode() { return Objects.hash(chatId, userId); }
    }

    @Id @Column(name = "chat_id") private UUID chatId;
    @Id @Column(name = "user_id") private UUID userId;
    @Column(name = "joined_at", nullable = false) private Instant joinedAt;

    protected GroupVoiceChatParticipant() {}
    public GroupVoiceChatParticipant(UUID chatId, UUID userId, Instant now) { this.chatId = chatId; this.userId = userId; this.joinedAt = now; }
    public UUID getChatId() { return chatId; }
    public UUID getUserId() { return userId; }
    public Instant getJoinedAt() { return joinedAt; }
}
