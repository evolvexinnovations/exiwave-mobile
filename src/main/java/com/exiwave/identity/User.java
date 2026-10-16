package com.exiwave.identity;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "app_user")
public class User {
    @Id
    private UUID id;
    @Column(name = "phone_hash", nullable = false, unique = true, length = 64)
    private String phoneHash;
    @Column(name = "phone_region", length = 2)
    private String phoneRegion;
    @Column(name = "display_name", nullable = false, length = 80)
    private String displayName = "";
    @Column(nullable = false, length = 200)
    private String about = "";
    @Column(length = 255)
    private String email;
    @Column(name = "password_hash", length = 100)
    private String passwordHash;
    @Column(nullable = false, length = 300)
    private String address = "";
    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 24)
    private UserState state = UserState.ACTIVE;
    @Column(name = "deletion_requested_at")
    private Instant deletionRequestedAt;
    @Column(name = "created_at", nullable = false)
    private Instant createdAt;
    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;
    @Version
    private long version;

    protected User() {}

    public User(String phoneHash, String phoneRegion, Instant now) {
        this.id = UUID.randomUUID();
        this.phoneHash = phoneHash;
        this.phoneRegion = phoneRegion;
        this.createdAt = now;
        this.updatedAt = now;
    }

    public UUID getId() { return id; }
    public String getPhoneHash() { return phoneHash; }
    public String getPhoneRegion() { return phoneRegion; }
    public String getDisplayName() { return displayName; }
    public String getAbout() { return about; }
    public String getEmail() { return email; }
    public String getPasswordHash() { return passwordHash; }
    public String getAddress() { return address; }
    public boolean hasPassword() { return passwordHash != null && !passwordHash.isBlank(); }
    public UserState getState() { return state; }
    public Instant getDeletionRequestedAt() { return deletionRequestedAt; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }
    public long getVersion() { return version; }

    public boolean isActive() { return state == UserState.ACTIVE; }

    public void updateProfile(String displayName, String about, Instant now) {
        if (displayName != null) this.displayName = displayName;
        if (about != null) this.about = about;
        this.updatedAt = now;
    }

    /** Set (or complete) the password credential and contact details during registration. */
    public void register(String name, String email, String passwordHash, String address, Instant now) {
        if (name != null && !name.isBlank()) this.displayName = name;
        this.email = email;
        this.passwordHash = passwordHash;
        if (address != null) this.address = address;
        this.updatedAt = now;
    }

    public void setState(UserState state, Instant now) {
        this.state = state;
        this.updatedAt = now;
        if (state == UserState.DELETION_REQUESTED) this.deletionRequestedAt = now;
        if (state == UserState.ACTIVE) this.deletionRequestedAt = null;
    }

    /** Irreversible: removes identifying fields but keeps the row so foreign keys stay valid. */
    public void anonymize(Instant now) {
        this.phoneHash = "deleted:" + id;
        this.phoneRegion = null;
        this.displayName = "";
        this.about = "";
        this.email = null;
        this.passwordHash = null;
        this.address = "";
        this.state = UserState.DELETED;
        this.updatedAt = now;
    }
}
