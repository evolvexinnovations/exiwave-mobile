package com.exiwave.circles.verification;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

/** A supporting document. Bytes stay in the database (like transfer blobs) and are only ever streamed to the applicant or a reviewer. */
@Entity
@Table(name = "community_verification_evidence")
public class VerificationEvidence {
    @Id private UUID id;
    @Column(name = "request_id", nullable = false) private UUID requestId;
    @Column(name = "file_name", nullable = false, length = 160) private String fileName;
    @Column(name = "content_type", nullable = false, length = 40) private String contentType;
    @Column(name = "size_bytes", nullable = false) private int sizeBytes;
    @Column(nullable = false, length = 64) private String sha256;
    @Basic(fetch = FetchType.LAZY) @Column(nullable = false) private byte[] data;
    @Column(name = "uploaded_by", nullable = false) private UUID uploadedBy;
    @Column(name = "created_at", nullable = false) private Instant createdAt;

    protected VerificationEvidence() {}
    public VerificationEvidence(UUID requestId, String fileName, String contentType, byte[] data, String sha256, UUID uploadedBy, Instant now) {
        this.id = UUID.randomUUID(); this.requestId = requestId; this.fileName = fileName; this.contentType = contentType;
        this.sizeBytes = data.length; this.sha256 = sha256; this.data = data; this.uploadedBy = uploadedBy; this.createdAt = now;
    }
    public UUID getId() { return id; }
    public UUID getRequestId() { return requestId; }
    public String getFileName() { return fileName; }
    public String getContentType() { return contentType; }
    public int getSizeBytes() { return sizeBytes; }
    public String getSha256() { return sha256; }
    public byte[] getData() { return data; }
    public UUID getUploadedBy() { return uploadedBy; }
    public Instant getCreatedAt() { return createdAt; }
}
