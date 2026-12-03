package com.exiwave.identity;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "device")
public class Device {
    @Id
    private UUID id;
    @Column(name = "user_id", nullable = false)
    private UUID userId;
    @Column(nullable = false, length = 80)
    private String name = "";
    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 16)
    private Platform platform;
    @Column(name = "app_version", length = 32)
    private String appVersion;
    @Column(name = "push_provider", length = 16)
    private String pushProvider;
    @Column(name = "push_token", length = 255)
    private String pushToken;
    @Column(name = "push_token_invalid_at")
    private Instant pushTokenInvalidAt;
    @Column(name = "identity_key", length = 512)
    private String identityKey;
    @Column(name = "signed_prekey", length = 1024)
    private String signedPrekey;
    @Column(name = "one_time_prekeys")
    private String oneTimePrekeys;
    @Column(name = "key_version", nullable = false)
    private int keyVersion;
    @Column(name = "created_at", nullable = false)
    private Instant createdAt;
    @Column(name = "last_seen_at")
    private Instant lastSeenAt;
    @Column(name = "revoked_at")
    private Instant revokedAt;
    /** Android ID / iOS identifierForVendor (V74). IMEI can't be read by apps on Android 10+. */
    @Column(name = "hardware_id", length = 64)
    private String hardwareId;
    @Column(name = "model", length = 64)
    private String model;
    @Column(name = "manufacturer", length = 64)
    private String manufacturer;
    @Column(name = "os_version", length = 32)
    private String osVersion;
    @Column(name = "identity_at")
    private Instant identityAt;
    @Version
    private long version;

    protected Device() {}

    public Device(UUID userId, String name, Platform platform, String appVersion, Instant now) {
        this.id = UUID.randomUUID();
        this.userId = userId;
        this.name = name == null ? "" : name;
        this.platform = platform;
        this.appVersion = appVersion;
        this.createdAt = now;
        this.lastSeenAt = now;
    }

    public UUID getId() { return id; }
    public UUID getUserId() { return userId; }
    public String getName() { return name; }
    public Platform getPlatform() { return platform; }
    public String getAppVersion() { return appVersion; }
    public String getPushProvider() { return pushProvider; }
    public String getPushToken() { return pushToken; }
    public Instant getPushTokenInvalidAt() { return pushTokenInvalidAt; }
    public String getIdentityKey() { return identityKey; }
    public String getSignedPrekey() { return signedPrekey; }
    public String getOneTimePrekeys() { return oneTimePrekeys; }
    public int getKeyVersion() { return keyVersion; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getLastSeenAt() { return lastSeenAt; }
    public Instant getRevokedAt() { return revokedAt; }

    public boolean isActive() { return revokedAt == null; }
    public boolean hasUsablePushToken() { return pushToken != null && pushTokenInvalidAt == null; }

    public void touch(Instant now, String appVersion) {
        this.lastSeenAt = now;
        if (appVersion != null) this.appVersion = appVersion;
    }
    public void rename(String name) { this.name = name; }
    public void setIdentity(String hardwareId, String model, String manufacturer, String osVersion, Instant now) {
        this.hardwareId = hardwareId;
        this.model = model;
        this.manufacturer = manufacturer;
        this.osVersion = osVersion;
        this.identityAt = now;
    }
    public String getHardwareId() { return hardwareId; }
    public String getModel() { return model; }
    public String getManufacturer() { return manufacturer; }
    public String getOsVersion() { return osVersion; }
    public void setPushToken(String provider, String token) {
        this.pushProvider = provider;
        this.pushToken = token;
        this.pushTokenInvalidAt = null;
    }
    public void clearPushToken() { this.pushProvider = null; this.pushToken = null; this.pushTokenInvalidAt = null; }
    public void markPushTokenInvalid(Instant now) { this.pushTokenInvalidAt = now; }
    public void publishKeys(String identityKey, String signedPrekey, String oneTimePrekeys) {
        this.identityKey = identityKey;
        this.signedPrekey = signedPrekey;
        this.oneTimePrekeys = oneTimePrekeys;
        this.keyVersion++;
    }
    public void setOneTimePrekeys(String oneTimePrekeys) { this.oneTimePrekeys = oneTimePrekeys; }
    public void revoke(Instant now) {
        this.revokedAt = now;
        clearPushToken();
        this.identityKey = null;
        this.signedPrekey = null;
        this.oneTimePrekeys = null;
    }
}
