package com.exiwave.messaging;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

/** Opaque, bounded-lifetime transport record. The server never inspects {@code ciphertext}. */
@Entity
@Table(name = "message_envelope")
public class MessageEnvelope {
    @Id
    private UUID id;
    @Column(name = "sender_id", nullable = false)
    private UUID senderId;
    @Column(name = "sender_device_id", nullable = false)
    private UUID senderDeviceId;
    @Column(name = "client_message_id", nullable = false, length = 64)
    private String clientMessageId;
    @Column(name = "conversation_type", nullable = false, length = 8)
    private String conversationType;
    @Column(name = "recipient_user_id")
    private UUID recipientUserId;
    @Column(name = "group_id")
    private UUID groupId;
    @Column(name = "content_type", nullable = false, length = 32)
    private String contentType;
    @Column(name = "envelope_header", length = 2048)
    private String header;
    @Column(nullable = false)
    private byte[] ciphertext;
    @Column(nullable = false)
    private long sequence;
    /**
     * 23 Dec (V109): the conversation this envelope belongs to ("d:<a>:<b>" / "g:<groupId>") and its number in that
     * conversation (1, 2, 3 ... with no gaps). Set by the database trigger in the insert itself, read back after it;
     * null for server-made envelopes (receipts, read sync, group events, official.*).
     */
    @org.hibernate.annotations.Generated(event = org.hibernate.generator.EventType.INSERT)
    @Column(name = "conversation_key", insertable = false, updatable = false, length = 80)
    private String conversationKey;
    @org.hibernate.annotations.Generated(event = org.hibernate.generator.EventType.INSERT)
    @Column(name = "conv_seq", insertable = false, updatable = false)
    private Long convSeq;
    @Column(name = "created_at", nullable = false)
    private Instant createdAt;
    @Column(name = "expires_at", nullable = false)
    private Instant expiresAt;
    /** TC-258: when this message disappears (server clock); null = no disappearing timer. */
    @Column(name = "disappear_at")
    private Instant disappearAt;

    protected MessageEnvelope() {}

    public MessageEnvelope(UUID senderId, UUID senderDeviceId, String clientMessageId, String conversationType, UUID recipientUserId,
                           UUID groupId, String contentType, String header, byte[] ciphertext, long sequence, Instant now, Instant expiresAt) {
        this.id = UUID.randomUUID();
        this.senderId = senderId;
        this.senderDeviceId = senderDeviceId;
        this.clientMessageId = clientMessageId;
        this.conversationType = conversationType;
        this.recipientUserId = recipientUserId;
        this.groupId = groupId;
        this.contentType = contentType;
        this.header = header;
        this.ciphertext = ciphertext;
        this.sequence = sequence;
        this.createdAt = now;
        this.expiresAt = expiresAt;
    }

    public UUID getId() { return id; }
    public UUID getSenderId() { return senderId; }
    public UUID getSenderDeviceId() { return senderDeviceId; }
    public String getClientMessageId() { return clientMessageId; }
    public String getConversationType() { return conversationType; }
    public UUID getRecipientUserId() { return recipientUserId; }
    public UUID getGroupId() { return groupId; }
    public String getContentType() { return contentType; }
    public String getHeader() { return header; }
    public byte[] getCiphertext() { return ciphertext; }
    public long getSequence() { return sequence; }
    public String getConversationKey() { return conversationKey; }
    public Long getConvSeq() { return convSeq; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getExpiresAt() { return expiresAt; }
    public Instant getDisappearAt() { return disappearAt; }
    /** The message disappears at `at`; the relay copy never outlives it. */
    public void disappearAt(Instant at) {
        this.disappearAt = at;
        if (at != null && at.isBefore(expiresAt)) this.expiresAt = at;
    }
}
