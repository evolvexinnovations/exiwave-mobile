package com.exiwave.connect.domain;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

/** A photo a customer sent while the business team handles the chat (encrypted; see V52). */
@Entity
@Table(name = "connect_chat_photo")
public class ChatPhoto {
    @Id private UUID id;
    @Column(name = "org_id", nullable = false) private UUID orgId;
    @Column(name = "conversation_id", nullable = false) private UUID conversationId;
    @Column(name = "content_type", nullable = false, length = 40) private String contentType;
    @Column(name = "size_bytes", nullable = false) private int sizeBytes;
    @Column(name = "data_enc", nullable = false) private byte[] dataEnc;
    @Column(name = "created_at", nullable = false) private Instant createdAt;

    protected ChatPhoto() {}

    public ChatPhoto(UUID orgId, UUID conversationId, String contentType, int sizeBytes, byte[] dataEnc, Instant createdAt) {
        this.id = UUID.randomUUID();
        this.orgId = orgId; this.conversationId = conversationId; this.contentType = contentType;
        this.sizeBytes = sizeBytes; this.dataEnc = dataEnc; this.createdAt = createdAt;
    }

    public UUID getId() { return id; }
    public UUID getOrgId() { return orgId; }
    public UUID getConversationId() { return conversationId; }
    public String getContentType() { return contentType; }
    public int getSizeBytes() { return sizeBytes; }
    public byte[] getDataEnc() { return dataEnc; }
    public Instant getCreatedAt() { return createdAt; }
}
