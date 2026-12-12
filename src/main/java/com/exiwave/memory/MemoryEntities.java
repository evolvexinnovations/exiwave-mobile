package com.exiwave.memory;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

public final class MemoryEntities {
    private MemoryEntities() {}

    @Entity(name = "MemorySetting")
    @Table(name = "memory_setting")
    public static class Setting {
        @Id @Column(name = "user_id") private UUID userId;
        @Column(nullable = false) private boolean enabled;
        @Column(name = "enabled_at") private Instant enabledAt;
        @Column(name = "updated_at", nullable = false) private Instant updatedAt;

        protected Setting() {}
        public Setting(UUID userId, Instant now) { this.userId = userId; this.updatedAt = now; }
        public UUID getUserId() { return userId; }
        public boolean isEnabled() { return enabled; }
        public Instant getEnabledAt() { return enabledAt; }
        public void set(boolean enabled, Instant now) { this.enabled = enabled; this.enabledAt = enabled ? now : null; this.updatedAt = now; }
    }

    @Entity(name = "MemoryEntry")
    @Table(name = "memory_entry")
    public static class Entry {
        @Id private UUID id;
        @Column(name = "user_id", nullable = false) private UUID userId;
        @Column(nullable = false, length = 1000) private String content;
        @Column(nullable = false, length = 32) private String source;
        @Column(name = "source_ref", length = 128) private String sourceRef;
        @Column(name = "created_at", nullable = false) private Instant createdAt;
        @Column(name = "updated_at", nullable = false) private Instant updatedAt;

        protected Entry() {}
        public Entry(UUID userId, String content, String source, String sourceRef, Instant now) {
            this.id = UUID.randomUUID(); this.userId = userId; this.content = content; this.source = source; this.sourceRef = sourceRef; this.createdAt = now; this.updatedAt = now;
        }
        public UUID getId() { return id; }
        public UUID getUserId() { return userId; }
        public String getContent() { return content; }
        public String getSource() { return source; }
        public String getSourceRef() { return sourceRef; }
        public Instant getCreatedAt() { return createdAt; }
        public Instant getUpdatedAt() { return updatedAt; }
        public void setContent(String content, Instant now) { this.content = content; this.updatedAt = now; }
    }

    /** One Exi conversation turn, kept only while Memory is on (see {@link ConversationHistoryService}). */
    @Entity(name = "AssistantTurn")
    @Table(name = "assistant_turn")
    public static class Turn {
        @Id private UUID id;
        @Column(name = "user_id", nullable = false) private UUID userId;
        @Column(nullable = false, length = 16) private String role;
        @Column(nullable = false, length = 2000) private String content;
        @Column(name = "created_at", nullable = false) private Instant createdAt;
        /** The app's id for the question + answer pair this turn belongs to (null for older turns). */
        @Column(name = "exchange_id") private UUID exchangeId;

        protected Turn() {}
        public Turn(UUID userId, String role, String content, Instant now) { this(userId, role, content, now, null); }
        public Turn(UUID userId, String role, String content, Instant now, UUID exchangeId) {
            this.id = UUID.randomUUID(); this.userId = userId; this.role = role; this.content = content; this.createdAt = now; this.exchangeId = exchangeId;
        }
        public UUID getExchangeId() { return exchangeId; }
        public UUID getId() { return id; }
        public UUID getUserId() { return userId; }
        public String getRole() { return role; }
        public String getContent() { return content; }
        public Instant getCreatedAt() { return createdAt; }
    }
}
