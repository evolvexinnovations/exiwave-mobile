package com.exiwave.identity;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

/** A phone-verified sign-in waiting for the account's two-step PIN (10 minutes, 5 tries). */
@Entity
@Table(name = "two_step_challenge")
public class TwoStepChallenge {
    public static final int MAX_ATTEMPTS = 5;
    @Id
    private UUID id;
    @Column(name = "user_id", nullable = false)
    private UUID userId;
    @Column(name = "device_name", length = 80)
    private String deviceName;
    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 16)
    private Platform platform;
    @Column(name = "app_version", length = 32)
    private String appVersion;
    @Column(name = "device_id")
    private UUID deviceId;
    @Column(nullable = false)
    private int attempts;
    @Column(name = "created_at", nullable = false)
    private Instant createdAt;
    @Column(name = "expires_at", nullable = false)
    private Instant expiresAt;
    @Column(name = "consumed_at")
    private Instant consumedAt;

    protected TwoStepChallenge() {}

    public TwoStepChallenge(UUID userId, String deviceName, Platform platform, String appVersion, UUID deviceId, Instant now, Instant expiresAt) {
        this.id = UUID.randomUUID();
        this.userId = userId;
        this.deviceName = deviceName;
        this.platform = platform;
        this.appVersion = appVersion;
        this.deviceId = deviceId;
        this.createdAt = now;
        this.expiresAt = expiresAt;
    }

    public UUID getId() { return id; }
    public UUID getUserId() { return userId; }
    public String getDeviceName() { return deviceName; }
    public Platform getPlatform() { return platform; }
    public String getAppVersion() { return appVersion; }
    public UUID getDeviceId() { return deviceId; }
    public int getAttempts() { return attempts; }
    public Instant getExpiresAt() { return expiresAt; }
    public boolean isUsable(Instant now) { return consumedAt == null && attempts < MAX_ATTEMPTS && expiresAt.isAfter(now); }
    public void recordAttempt() { attempts++; }
    public void consume(Instant now) { consumedAt = now; }
}
