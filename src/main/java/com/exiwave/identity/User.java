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
    @Enumerated(EnumType.STRING)
    @Column(name = "group_add_visibility", nullable = false, length = 20)
    private Visibility groupAddVisibility = Visibility.EVERYONE;
    @Enumerated(EnumType.STRING)
    @Column(name = "about_visibility", nullable = false, length = 20)
    private Visibility aboutVisibility = Visibility.EVERYONE;
    /** 4 Dec (EXI-SIP Privacy Guard): who sees my number on my profile (V85). */
    @Enumerated(EnumType.STRING)
    @Column(name = "phone_visibility", nullable = false, length = 20)
    private Visibility phoneVisibility = Visibility.EVERYONE;
    @Column(length = 32)
    private String username;
    /** Languages the person speaks (shown under their name), comma-separated lower-case codes, e.g. "en,te". */
    @Column(nullable = false, length = 32)
    private String languages = "";
    @Column(name = "two_step_pin_hash", length = 100)
    private String twoStepPinHash;
    @Column(name = "two_step_reset_at")
    private Instant twoStepResetAt;
    /** 22 Dec: verified recovery email for two-step verification (null = none). */
    @Column(name = "two_step_email", length = 254)
    private String twoStepEmail;
    /** 22 Dec: an address waiting for its emailed code. */
    @Column(name = "two_step_email_pending", length = 254)
    private String twoStepEmailPending;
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
    public String getUsername() { return username; }
    public void setUsername(String username, Instant now) { this.username = username; this.updatedAt = now; }
    public java.util.List<String> getLanguages() {
        return languages == null || languages.isBlank() ? java.util.List.of() : java.util.List.of(languages.split(","));
    }
    public void setLanguages(java.util.List<String> codes, Instant now) { this.languages = String.join(",", codes); this.updatedAt = now; }
    /** Change number (WhatsApp): the account, chats and groups move to the new number. */
    public void changePhone(String phoneHash, String region, String e164, Instant now) { this.phoneHash = phoneHash; this.phoneRegion = region; this.phoneE164 = e164; this.updatedAt = now; }
    public boolean hasTwoStepPin() { return twoStepPinHash != null && !twoStepPinHash.isBlank(); }
    public String getTwoStepPinHash() { return twoStepPinHash; }
    public Instant getTwoStepResetAt() { return twoStepResetAt; }
    public void setTwoStepPin(String hash, Instant now) { this.twoStepPinHash = hash; this.twoStepResetAt = null; this.updatedAt = now; }
    /** "Forgot PIN": the PIN can be skipped after the waiting period (WhatsApp: 7 days). */
    public void requestTwoStepReset(Instant at) { if (this.twoStepResetAt == null) this.twoStepResetAt = at; }
    public boolean twoStepResetDue(Instant now) { return twoStepResetAt != null && !twoStepResetAt.isAfter(now); }
    public String getTwoStepEmail() { return twoStepEmail; }
    public String getTwoStepEmailPending() { return twoStepEmailPending; }
    public void setTwoStepEmailPending(String email, Instant now) { this.twoStepEmailPending = email; this.updatedAt = now; }
    /** The pending address becomes the recovery email (after its code was typed). */
    public void confirmTwoStepEmail(Instant now) { this.twoStepEmail = this.twoStepEmailPending; this.twoStepEmailPending = null; this.updatedAt = now; }
    public void clearTwoStepEmail(Instant now) { this.twoStepEmail = null; this.twoStepEmailPending = null; this.updatedAt = now; }
    public UserState getState() { return state; }
    public Instant getAvatarUpdatedAt() { return avatarUpdatedAt; }
    public void markAvatar(Instant now) { this.avatarUpdatedAt = now; this.updatedAt = now; }
    public void clearAvatar(Instant now) { this.avatarUpdatedAt = null; this.updatedAt = now; }
    public PhotoVisibility getPhotoVisibility() { return photoVisibility; }
    public void setPhotoVisibility(PhotoVisibility v) { if (v != null) this.photoVisibility = v; }
    public Visibility getGroupAddVisibility() { return groupAddVisibility == null ? Visibility.EVERYONE : groupAddVisibility; }
    public void setGroupAddVisibility(Visibility v) { if (v != null) this.groupAddVisibility = v; }
    public Visibility getAboutVisibility() { return aboutVisibility == null ? Visibility.EVERYONE : aboutVisibility; }
    public void setAboutVisibility(Visibility v) { if (v != null) this.aboutVisibility = v; }
    public Visibility getPhoneVisibility() { return phoneVisibility == null ? Visibility.EVERYONE : phoneVisibility; }
    public void setPhoneVisibility(Visibility v) { if (v != null) this.phoneVisibility = v; }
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
        this.groupAddVisibility = Visibility.EVERYONE;
        this.twoStepPinHash = null;
        this.twoStepResetAt = null;
        this.twoStepEmail = null;
        this.twoStepEmailPending = null;
        this.username = null;
        this.languages = "";
        this.aboutVisibility = Visibility.EVERYONE;
        this.phoneVisibility = Visibility.EVERYONE;
        this.state = UserState.DELETED;
        this.updatedAt = now;
    }
}
