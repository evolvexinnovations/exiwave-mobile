package com.exiwave.backup;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

/** Metadata about a client-side encrypted backup the user made. The backup file itself never reaches the server. */
@Entity
@Table(name = "backup_manifest")
public class BackupManifest {
    @Id private UUID id;
    @Column(name = "user_id", nullable = false) private UUID userId;
    @Column(name = "device_id", nullable = false) private UUID deviceId;
    @Column(name = "format_version", nullable = false) private int formatVersion;
    @Column(name = "size_bytes", nullable = false) private long sizeBytes;
    @Column(name = "checksum_sha256", nullable = false, length = 64) private String checksum;
    @Column(nullable = false, length = 24) private String destination;
    @Column(name = "created_at", nullable = false) private Instant createdAt;

    protected BackupManifest() {}
    public BackupManifest(UUID userId, UUID deviceId, int formatVersion, long sizeBytes, String checksum, String destination, Instant now) {
        this.id = UUID.randomUUID(); this.userId = userId; this.deviceId = deviceId; this.formatVersion = formatVersion; this.sizeBytes = sizeBytes;
        this.checksum = checksum; this.destination = destination; this.createdAt = now;
    }
    public UUID getId() { return id; }
    public UUID getUserId() { return userId; }
    public UUID getDeviceId() { return deviceId; }
    public int getFormatVersion() { return formatVersion; }
    public long getSizeBytes() { return sizeBytes; }
    public String getChecksum() { return checksum; }
    public String getDestination() { return destination; }
    public Instant getCreatedAt() { return createdAt; }
}
