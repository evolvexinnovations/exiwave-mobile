package com.exiwave.transfer;

import jakarta.persistence.*;

import java.util.UUID;

/**
 * Bytes of a relayed attachment, kept only until the recipient has fetched it or the session expires.
 * Database-backed so every ECS task sees it; production may swap in an S3 bucket with a lifecycle
 * rule behind {@link TransferBlobStore}.
 */
@Entity
@Table(name = "transfer_blob")
public class TransferBlob {
    @Id @Column(name = "session_id") private UUID sessionId;
    @Column(nullable = false) private byte[] data;

    protected TransferBlob() {}
    public TransferBlob(UUID sessionId, byte[] data) { this.sessionId = sessionId; this.data = data; }
    public UUID getSessionId() { return sessionId; }
    public byte[] getData() { return data; }
}
