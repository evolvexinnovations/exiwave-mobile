package com.exiwave.groups;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "group_chat")
public class GroupChat {
    @Id
    private UUID id;
    @Column(nullable = false, length = 100)
    private String name;
    @Column(nullable = false, length = 500)
    private String description = "";
    @Column(name = "created_by", nullable = false)
    private UUID createdBy;
    @Column(name = "only_admins_post", nullable = false)
    private boolean onlyAdminsPost;
    @Column(name = "only_admins_invite", nullable = false)
    private boolean onlyAdminsInvite;
    @Column(name = "created_at", nullable = false)
    private Instant createdAt;
    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;
    @Column(name = "deleted_at")
    private Instant deletedAt;
    @Column(name = "avatar_updated_at")
    private Instant avatarUpdatedAt;
    // ---- privacy / activity settings (defaults: see GroupSettingsDefaults) ----
    @Column(name = "show_read_receipts", nullable = false)
    private boolean showReadReceipts = GroupSettingsDefaults.SHOW_READ_RECEIPTS;
    @Column(name = "track_read_receipts", nullable = false)
    private boolean trackReadReceipts = GroupSettingsDefaults.TRACK_READ_RECEIPTS;
    @Column(name = "show_read_timestamps", nullable = false)
    private boolean showReadTimestamps = GroupSettingsDefaults.SHOW_READ_TIMESTAMPS;
    @Column(name = "show_delivery_info", nullable = false)
    private boolean showDeliveryInfo = GroupSettingsDefaults.SHOW_DELIVERY_INFO;
    @Column(name = "show_typing", nullable = false)
    private boolean showTyping = GroupSettingsDefaults.SHOW_TYPING;
    @Column(name = "show_recording", nullable = false)
    private boolean showRecording = GroupSettingsDefaults.SHOW_RECORDING;
    @Column(name = "join_approval", nullable = false)
    private boolean joinApproval;
    @Column(name = "settings_updated_by")
    private UUID settingsUpdatedBy;
    @Column(name = "settings_updated_at")
    private Instant settingsUpdatedAt;
    /** Set when this is a community's announcement group: membership then mirrors the community. */
    @Column(name = "community_id")
    private UUID communityId;
    @Version
    private long version;

    protected GroupChat() {}

    public GroupChat(String name, String description, UUID createdBy, Instant now) {
        this.id = UUID.randomUUID();
        this.name = name;
        this.description = description == null ? "" : description;
        this.createdBy = createdBy;
        this.createdAt = now;
        this.updatedAt = now;
        this.onlyAdminsPost = GroupSettingsDefaults.ONLY_ADMINS_POST;
        this.onlyAdminsInvite = GroupSettingsDefaults.ONLY_ADMINS_ADD;
    }

    public UUID getId() { return id; }
    public String getName() { return name; }
    public String getDescription() { return description; }
    public UUID getCreatedBy() { return createdBy; }
    public boolean isOnlyAdminsPost() { return onlyAdminsPost; }
    public boolean isOnlyAdminsInvite() { return onlyAdminsInvite; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }
    public Instant getDeletedAt() { return deletedAt; }
    public Instant getAvatarUpdatedAt() { return avatarUpdatedAt; }
    public long getVersion() { return version; }
    public boolean isDeleted() { return deletedAt != null; }
    public boolean isShowReadReceipts() { return showReadReceipts; }
    public boolean isTrackReadReceipts() { return trackReadReceipts; }
    public boolean isShowReadTimestamps() { return showReadTimestamps; }
    public boolean isShowDeliveryInfo() { return showDeliveryInfo; }
    public boolean isShowTyping() { return showTyping; }
    public boolean isShowRecording() { return showRecording; }
    public UUID getSettingsUpdatedBy() { return settingsUpdatedBy; }
    public boolean isJoinApproval() { return joinApproval; }
    public UUID getCommunityId() { return communityId; }
    public boolean isCommunityManaged() { return communityId != null; }
    /** A community's announcement group: only admins post, only admins add (members come from the community). */
    public static GroupChat announcements(UUID communityId, String name, UUID createdBy, Instant now) {
        GroupChat g = new GroupChat(name, "", createdBy, now);
        g.communityId = communityId;
        g.onlyAdminsPost = true;
        g.onlyAdminsInvite = true;
        return g;
    }
    /** "Approve new members" (WhatsApp): people joining by link must be approved by an admin. */
    public boolean setJoinApproval(Boolean on, UUID by, Instant now) {
        if (on == null || on == joinApproval) return false;
        joinApproval = on; settingsUpdatedBy = by; settingsUpdatedAt = now; updatedAt = now;
        return true;
    }
    public Instant getSettingsUpdatedAt() { return settingsUpdatedAt; }

    /** Apply a partial settings change (nulls = unchanged). Returns the names of the settings that changed. */
    public java.util.List<String> applySettings(Boolean showReadReceipts, Boolean trackReadReceipts, Boolean showReadTimestamps,
                                                Boolean showDeliveryInfo, Boolean showTyping, Boolean showRecording,
                                                Boolean onlyAdminsPost, Boolean onlyAdminsAdd, UUID by, Instant now) {
        java.util.List<String> changed = new java.util.ArrayList<>();
        if (showReadReceipts != null && showReadReceipts != this.showReadReceipts) { this.showReadReceipts = showReadReceipts; changed.add("showReadReceipts"); }
        if (trackReadReceipts != null && trackReadReceipts != this.trackReadReceipts) { this.trackReadReceipts = trackReadReceipts; changed.add("trackReadReceipts"); }
        if (showReadTimestamps != null && showReadTimestamps != this.showReadTimestamps) { this.showReadTimestamps = showReadTimestamps; changed.add("showReadTimestamps"); }
        if (showDeliveryInfo != null && showDeliveryInfo != this.showDeliveryInfo) { this.showDeliveryInfo = showDeliveryInfo; changed.add("showDeliveryInfo"); }
        if (showTyping != null && showTyping != this.showTyping) { this.showTyping = showTyping; changed.add("showTyping"); }
        if (showRecording != null && showRecording != this.showRecording) { this.showRecording = showRecording; changed.add("showRecording"); }
        if (onlyAdminsPost != null && onlyAdminsPost != this.onlyAdminsPost) { this.onlyAdminsPost = onlyAdminsPost; changed.add("onlyAdminsPost"); }
        if (onlyAdminsAdd != null && onlyAdminsAdd != this.onlyAdminsInvite) { this.onlyAdminsInvite = onlyAdminsAdd; changed.add("onlyAdminsAdd"); }
        if (!changed.isEmpty()) { this.settingsUpdatedBy = by; this.settingsUpdatedAt = now; this.updatedAt = now; }
        return changed;
    }

    /**
     * Effective receipt rules for this group (single source of truth, used by messaging):
     * READ receipts are only collected when tracking is on, and only reported to the sender when
     * they are also shown. Timestamps are an additional opt-in on top of shown receipts.
     */
    public boolean readReceiptsReported() { return trackReadReceipts && showReadReceipts; }

    public void markAvatar(Instant now) { this.avatarUpdatedAt = now; this.updatedAt = now; }
    public void clearAvatar(Instant now) { this.avatarUpdatedAt = null; this.updatedAt = now; }

    public void update(String name, String description, Boolean onlyAdminsPost, Boolean onlyAdminsInvite, Instant now) {
        if (name != null) this.name = name;
        if (description != null) this.description = description;
        if (onlyAdminsPost != null) this.onlyAdminsPost = onlyAdminsPost;
        if (onlyAdminsInvite != null) this.onlyAdminsInvite = onlyAdminsInvite;
        this.updatedAt = now;
    }
    public void delete(Instant now) { this.deletedAt = now; this.updatedAt = now; }
}
