package com.exiwave.channels;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

/** A WhatsApp-style Channel: admins post, followers read and react. Public by design (not E2E). */
@Entity
@Table(name = "channel")
public class Channel {
    @Id private UUID id;
    @Column(nullable = false, length = 100) private String name;
    @Column(nullable = false, length = 500) private String description = "";
    @Column(name = "owner_id", nullable = false) private UUID ownerId;
    @Column(nullable = false) private boolean verified;
    @Column(name = "avatar_updated_at") private Instant avatarUpdatedAt;
    @Column(name = "created_at", nullable = false) private Instant createdAt;
    @Column(name = "updated_at", nullable = false) private Instant updatedAt;
    @Column(name = "deleted_at") private Instant deletedAt;
    /** Set when ExiWave took the channel down (Admin Console): hidden like a deleted channel, and the owner can't reopen it. */
    @Column(name = "taken_down_at") private Instant takenDownAt;
    /* 3 Dec: whose badge a verified channel carries, when and by which reviewer. */
    @Column(name = "verified_org_name", length = 120) private String verifiedOrgName;
    @Column(name = "verified_at") private Instant verifiedAt;
    @Column(name = "verified_by") private UUID verifiedBy;
    /* 23 Dec (Channels settings): category, who can find it, who can follow it, and the invite code (INVITE only). */
    @Column(nullable = false, length = 16) private String category = "OTHER";
    @Column(nullable = false, length = 10) private String discoverable = "EVERYONE";
    @Column(name = "follow_policy", nullable = false, length = 10) private String followPolicy = "EVERYONE";
    @Column(name = "invite_code", length = 24) private String inviteCode;
    /** 23 Dec (V108): channel banner (Channel Info). */
    @Column(name = "banner_updated_at") private Instant bannerUpdatedAt;
    public Instant getBannerUpdatedAt() { return bannerUpdatedAt; }
    public void markBanner(Instant now) { this.bannerUpdatedAt = now; this.updatedAt = now; }

    public static final java.util.List<String> CATEGORIES = java.util.List.of("TECH", "NEWS", "SPORTS", "MOVIES", "MUSIC", "COMEDY", "BUSINESS", "EDUCATION", "LIFESTYLE", "OTHER");
    public static final java.util.Set<String> FIND = java.util.Set.of("EVERYONE", "CONTACTS", "NOBODY");
    public static final java.util.Set<String> FOLLOW = java.util.Set.of("EVERYONE", "CONTACTS", "INVITE");

    public String getCategory() { return category == null ? "OTHER" : category; }
    public String getDiscoverable() { return discoverable == null ? "EVERYONE" : discoverable; }
    public String getFollowPolicy() { return followPolicy == null ? "EVERYONE" : followPolicy; }
    public String getInviteCode() { return inviteCode; }

    /** Null keeps a value; unknown values are refused. Turning on invite-only makes a code if there is none. */
    public void setPrivacy(String category, String discoverable, String followPolicy, Instant now) {
        if (category != null) this.category = pick(category, new java.util.HashSet<>(CATEGORIES), "category");
        if (discoverable != null) this.discoverable = pick(discoverable, FIND, "who can find");
        if (followPolicy != null) this.followPolicy = pick(followPolicy, FOLLOW, "who can follow");
        if ("INVITE".equals(this.followPolicy) && this.inviteCode == null) newInviteCode();
        this.updatedAt = now;
    }
    public String newInviteCode() {
        byte[] b = new byte[12];
        new java.security.SecureRandom().nextBytes(b);
        this.inviteCode = java.util.Base64.getUrlEncoder().withoutPadding().encodeToString(b);
        return inviteCode;
    }
    private static String pick(String v, java.util.Set<String> allowed, String what) {
        String u = v.trim().toUpperCase(java.util.Locale.ROOT);
        if (!allowed.contains(u)) throw com.exiwave.common.error.ApiException.badRequest("Unknown " + what + ": " + v);
        return u;
    }

    protected Channel() {}

    public Channel(String name, String description, UUID ownerId, Instant now) {
        this.id = UUID.randomUUID();
        this.name = name;
        this.description = description == null ? "" : description;
        this.ownerId = ownerId;
        this.createdAt = now;
        this.updatedAt = now;
    }

    public UUID getId() { return id; }
    public String getName() { return name; }
    public String getDescription() { return description; }
    public UUID getOwnerId() { return ownerId; }
    /** 30 Dec (owner): Transfer ownership - to one of the channel's admins (ChannelAdminInviteService). */
    public void setOwnerId(UUID ownerId, Instant now) { this.ownerId = ownerId; this.updatedAt = now; }
    public boolean isVerified() { return verified; }
    public Instant getAvatarUpdatedAt() { return avatarUpdatedAt; }
    public Instant getCreatedAt() { return createdAt; }
    public boolean isDeleted() { return deletedAt != null; }
    public void update(String name, String description, Instant now) {
        if (name != null) this.name = name;
        if (description != null) this.description = description;
        this.updatedAt = now;
    }
    public void markAvatar(Instant now) { this.avatarUpdatedAt = now; this.updatedAt = now; }
    public void clearAvatar(Instant now) { this.avatarUpdatedAt = null; this.updatedAt = now; }
    public void delete(Instant now) { this.deletedAt = now; this.updatedAt = now; }
    /** Reopen a deleted (closed) channel: public again, posts and followers as they were. */
    public void reopen(Instant now) { this.deletedAt = null; this.updatedAt = now; }
    public Instant getDeletedAt() { return deletedAt; }
    public boolean isTakenDown() { return takenDownAt != null; }
    public Instant getTakenDownAt() { return takenDownAt; }
    public String getVerifiedOrgName() { return verifiedOrgName; }
    public Instant getVerifiedAt() { return verifiedAt; }
    /** 23 Dec: paid plans — verified until this time (null = no end, e.g. a reviewer-granted badge). */
    @Column(name = "verified_until") private Instant verifiedUntil;
    @Column(name = "verified_plan", length = 8) private String verifiedPlan;
    public Instant getVerifiedUntil() { return verifiedUntil; }
    public String getVerifiedPlan() { return verifiedPlan; }
    public void verifyUntil(String orgName, UUID reviewer, String plan, Instant until, Instant now) {
        verify(orgName, reviewer, now); this.verifiedPlan = plan; this.verifiedUntil = until;
    }
    /** Renewal: the badge stays, the end moves later. */
    public void extendVerification(String plan, Instant until, Instant now) { this.verifiedPlan = plan; this.verifiedUntil = until; this.updatedAt = now; }
    public void verify(String orgName, UUID reviewer, Instant now) { this.verified = true; this.verifiedOrgName = orgName; this.verifiedAt = now; this.verifiedBy = reviewer; this.updatedAt = now; }
    public void unverify(Instant now) { this.verified = false; this.verifiedOrgName = null; this.verifiedAt = null; this.verifiedBy = null; this.verifiedUntil = null; this.verifiedPlan = null; this.updatedAt = now; }
}
