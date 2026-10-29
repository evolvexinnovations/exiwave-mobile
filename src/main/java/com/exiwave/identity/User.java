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
    /** The E.164 number itself (RDS is encrypted at rest). Stored so the app can show a number
     *  for someone you haven't named yet, WhatsApp-style. {@code phoneHash} remains the identity key. */
    @Column(name = "phone_e164", length = 24)
    private String phoneE164;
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
    @Column(name = "first_name", length = 80)
    private String firstName;
    @Column(name = "last_name", length = 80)
    private String lastName;
    @Column
    private Integer age;
    @Column(length = 100)
    private String country;
    @Column(name = "state_region", length = 120)
    private String stateRegion;
    @Column(length = 120)
    private String city;
    @Column(name = "marketing_opt_in", nullable = false)
    private boolean marketingOptIn = false;
    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 24)
    private UserState state = UserState.ACTIVE;
    @Column(name = "avatar_updated_at")
    private Instant avatarUpdatedAt;
    @Enumerated(EnumType.STRING)
    @Column(name = "photo_visibility", nullable = false, length = 20)
    private PhotoVisibility photoVisibility = PhotoVisibility.EVERYONE;
    @Column(name = "deletion_requested_at")
    private Instant deletionRequestedAt;
    /** PERSON (signs in with a phone) or BUSINESS (an ExiWave Connect business account; never signs in). */
    @Enumerated(EnumType.STRING)
    @Column(name = "account_type", nullable = false, length = 16)
    private AccountType accountType = AccountType.PERSON;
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

    /**
     * A business account owned by an ExiWave Connect organization. It has no phone number: the phone_hash column
     * (NOT NULL UNIQUE) gets a value no HMAC can produce ("b:" + id), so phone sign-in and contact discovery never match it.
     */
    public static User business(String displayName, String about, Instant now) {
        User u = new User();
        u.id = UUID.randomUUID();
        u.phoneHash = "b:" + u.id.toString().replace("-", "");
        u.accountType = AccountType.BUSINESS;
        u.displayName = displayName;
        u.about = about == null ? "" : about;
        u.photoVisibility = PhotoVisibility.EVERYONE;
        u.createdAt = now;
        u.updatedAt = now;
        return u;
    }

    public AccountType getAccountType() { return accountType; }
    public boolean isBusiness() { return accountType == AccountType.BUSINESS; }

    public UUID getId() { return id; }
    public String getPhoneHash() { return phoneHash; }
    public String getPhoneRegion() { return phoneRegion; }
    public String getPhoneE164() { return phoneE164; }
    /** Record (or backfill) the plaintext number; the hash is unchanged. */
    public void setPhoneE164(String e164, Instant now) {
        if (e164 != null && !e164.equals(this.phoneE164)) { this.phoneE164 = e164; this.updatedAt = now; }
    }
    public String getDisplayName() { return displayName; }
    public String getAbout() { return about; }
    public String getEmail() { return email; }
    public String getPasswordHash() { return passwordHash; }
    public String getAddress() { return address; }
    public String getFirstName() { return firstName; }
    public String getLastName() { return lastName; }
    public Integer getAge() { return age; }
    public String getCountry() { return country; }
    public String getStateRegion() { return stateRegion; }
    public String getCity() { return city; }
    public boolean isMarketingOptIn() { return marketingOptIn; }
    public boolean hasPassword() { return passwordHash != null && !passwordHash.isBlank(); }
    public UserState getState() { return state; }
    public Instant getAvatarUpdatedAt() { return avatarUpdatedAt; }
    public void markAvatar(Instant now) { this.avatarUpdatedAt = now; this.updatedAt = now; }
    public void clearAvatar(Instant now) { this.avatarUpdatedAt = null; this.updatedAt = now; }
    public PhotoVisibility getPhotoVisibility() { return photoVisibility; }
    public void setPhotoVisibility(PhotoVisibility v) { if (v != null) this.photoVisibility = v; }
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

    /**
     * Complete first-time registration (§5): name, credential, age and location. The public
     * {@code displayName} is derived from first + last name so the rest of the app keeps working.
     */
    public void register(String firstName, String lastName, String email, String passwordHash,
                         Integer age, String country, String stateRegion, String city,
                         boolean marketingOptIn, Instant now) {
        this.firstName = firstName == null ? null : firstName.trim();
        this.lastName = lastName == null ? null : lastName.trim();
        String combined = ((this.firstName == null ? "" : this.firstName) + " " + (this.lastName == null ? "" : this.lastName)).trim();
        if (!combined.isBlank()) this.displayName = combined;
        this.email = email;
        this.passwordHash = passwordHash;
        this.age = age;
        this.country = country == null || country.isBlank() ? null : country.trim();
        this.stateRegion = stateRegion == null || stateRegion.isBlank() ? null : stateRegion.trim();
        this.city = city == null || city.isBlank() ? null : city.trim();
        this.marketingOptIn = marketingOptIn;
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
        this.phoneE164 = null;
        this.displayName = "";
        this.about = "";
        this.email = null;
        this.passwordHash = null;
        this.address = "";
        this.firstName = null;
        this.lastName = null;
        this.age = null;
        this.country = null;
        this.stateRegion = null;
        this.city = null;
        this.marketingOptIn = false;
        this.avatarUpdatedAt = null;
        this.photoVisibility = PhotoVisibility.EVERYONE;
        this.state = UserState.DELETED;
        this.updatedAt = now;
    }
}
