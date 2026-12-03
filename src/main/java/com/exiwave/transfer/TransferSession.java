package com.exiwave.transfer;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

/** Temporary relay session for one attachment. The blob is deleted on completion or expiry. */
@Entity
@Table(name = "transfer_session")
public class TransferSession {
    @Id
    private UUID id;
    @Column(name = "sender_id", nullable = false) private UUID senderId;
    @Column(name = "recipient_user_id") private UUID recipientUserId;
    @Column(name = "group_id") private UUID groupId;
    @Column(name = "file_name", nullable = false, length = 255) private String fileName;
    @Column(name = "content_type", nullable = false, length = 100) private String contentType;
    @Column(name = "declared_size", nullable = false) private long declaredSize;
    @Column(name = "received_size", nullable = false) private long receivedSize;
    @Column(name = "checksum_sha256", length = 64) private String checksum;
    @Column(nullable = false, length = 12) private String state = "CREATED";  // CREATED | READY | COMPLETED | EXPIRED | CANCELLED
    @Column(name = "created_at", nullable = false) private Instant createdAt;
    @Column(name = "expires_at", nullable = false) private Instant expiresAt;
    @Column(name = "completed_at") private Instant completedAt;
    @Column(name = "download_count", nullable = false) private int downloadCount;
    /** CHAT (default: a message attachment) or STATUS (a status photo/video, pinned to the status on post). */
    @Column(nullable = false, length = 12) private String purpose = "CHAT";
    /** For STATUS transfers: the status this blob belongs to once pinned; null until then. */
    @Column(name = "status_id") private UUID statusId;
    /** Where the bytes live: DB (the relay table, up to the relay limit) or S3 (large status videos, TC-151). */
    @Column(nullable = false, length = 8) private String storage = "DB";
    /** S3 multipart upload id while a large upload is in progress. */
    @Column(name = "upload_id", length = 1024) private String uploadId;

    protected TransferSession() {}

    public TransferSession(UUID senderId, UUID recipientUserId, UUID groupId, String fileName, String contentType, long declaredSize,
                           String checksum, Instant now, Instant expiresAt) {
        this.id = UUID.randomUUID();
        this.senderId = senderId;
        this.recipientUserId = recipientUserId;
        this.groupId = groupId;
        this.fileName = fileName;
        this.contentType = contentType;
        this.declaredSize = declaredSize;
        this.checksum = checksum;
        this.createdAt = now;
        this.expiresAt = expiresAt;
    }

    public UUID getId() { return id; }
    public UUID getSenderId() { return senderId; }
    public UUID getRecipientUserId() { return recipientUserId; }
    public UUID getGroupId() { return groupId; }
    public String getFileName() { return fileName; }
    public String getContentType() { return contentType; }
    public long getDeclaredSize() { return declaredSize; }
    public long getReceivedSize() { return receivedSize; }
    public String getChecksum() { return checksum; }
    public String getState() { return state; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getExpiresAt() { return expiresAt; }
    public Instant getCompletedAt() { return completedAt; }
    public int getDownloadCount() { return downloadCount; }
    public String getPurpose() { return purpose; }
    public UUID getStatusId() { return statusId; }
    public boolean isStatusMedia() { return "STATUS".equals(purpose); }
    public boolean isLarge() { return "S3".equals(storage); }
    public String getUploadId() { return uploadId; }
    public void markLarge() { this.storage = "S3"; }
    public void largeUploadStarted(String uploadId) { this.uploadId = uploadId; }

    public void uploaded(long size, String checksum) { this.receivedSize = size; this.checksum = checksum; this.state = "READY"; }
    public void downloaded() { this.downloadCount++; }
    public void complete(Instant now) { this.state = "COMPLETED"; this.completedAt = now; }
    public void cancel() { this.state = "CANCELLED"; }
    public void expire() { this.state = "EXPIRED"; }
    public void markStatusPurpose() { this.purpose = "STATUS"; }
    /** Bind this STATUS transfer to a status and keep it alive exactly as long as the status. */
    public void pinToStatus(UUID statusId, Instant statusExpiresAt) { this.statusId = statusId; this.expiresAt = statusExpiresAt; }
}
