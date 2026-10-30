package com.exiwave.connect.domain;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

/** A message of a handed-off conversation, kept (encrypted) so staff can read and answer it in the console. */
@Entity
@Table(name = "connect_conversation_message")
public class ConversationMessage {
    @Id private UUID id;
    @Column(name = "conversation_id", nullable = false) private UUID conversationId;
    @Column(name = "direction", nullable = false, length = 8) private String direction;
    @Column(name = "author_user_id") private UUID authorUserId;
    @Column(name = "body_enc", nullable = false, columnDefinition = "text") private String bodyEnc;
    @Column(name = "created_at", nullable = false) private Instant createdAt;

    protected ConversationMessage() {}

    public ConversationMessage(UUID conversationId, String direction, UUID authorUserId, String bodyEnc, Instant createdAt) {
        this.id = UUID.randomUUID();
        this.conversationId = conversationId;
        this.direction = direction;
        this.authorUserId = authorUserId;
        this.bodyEnc = bodyEnc;
        this.createdAt = createdAt;
    }

    public UUID getId() { return id; }
    public UUID getConversationId() { return conversationId; }
    public String getDirection() { return direction; }
    public UUID getAuthorUserId() { return authorUserId; }
    public String getBodyEnc() { return bodyEnc; }
    public Instant getCreatedAt() { return createdAt; }
}
