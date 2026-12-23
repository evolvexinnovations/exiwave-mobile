package com.exiwave.notifications;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.util.UUID;

@Entity
@Table(name = "notification_preference")
public class NotificationPreference {
    @Id @Column(name = "user_id")
    private UUID userId;
    @Column(nullable = false) private boolean messages = true;
    @Column(nullable = false) private boolean calls = true;
    @Column(nullable = false) private boolean groups = true;
    @Column(nullable = false) private boolean status = true;
    @Column(nullable = false) private boolean circles = true;
    @Column(nullable = false) private boolean reminders = true;
    @Column(nullable = false) private boolean security = true;
    /** 23 Dec (Circle settings → Notifications): under the circles switch. */
    @Column(name = "circle_messages", nullable = false) private boolean circleMessages = true;
    @Column(name = "circle_mentions", nullable = false) private boolean circleMentions = true;
    @Column(name = "circle_announcements", nullable = false) private boolean circleAnnouncements = true;
    @Column(name = "circle_invites", nullable = false) private boolean circleInvites = true;
    /** 23 Dec (Channels settings → Notifications): new posts in channels I follow. */
    @Column(nullable = false) private boolean channels = true;
    @Column(name = "channel_preview", nullable = false) private boolean channelPreview = true;
    /** 23 Dec: Android channel for the space's tone + vibration (made by the app), or null for the normal one. */
    @Column(name = "group_channel", length = 40) private String groupChannel;
    @Column(name = "circle_channel", length = 40) private String circleChannel;
    @Column(name = "channel_channel", length = 40) private String channelChannel;

    static final java.util.regex.Pattern CUSTOM_CHANNEL = java.util.regex.Pattern.compile("^exi-c-[a-z]{2,12}-[a-z]{2,12}-v1$");
    public String getGroupChannel() { return groupChannel; }
    public String getCircleChannel() { return circleChannel; }
    public String getChannelChannel() { return channelChannel; }
    /** "" clears; anything that isn't an app channel id is refused. */
    public void setSpaceChannels(String group, String circle, String channel) {
        if (group != null) this.groupChannel = checkChannel(group);
        if (circle != null) this.circleChannel = checkChannel(circle);
        if (channel != null) this.channelChannel = checkChannel(channel);
    }
    private static String checkChannel(String v) {
        if (v.isBlank()) return null;
        if (!CUSTOM_CHANNEL.matcher(v).matches()) throw com.exiwave.common.error.ApiException.badRequest("Unknown notification channel.");
        return v;
    }
    /** 11 Dec: FULL (name + message), NAME (name only) or NONE ("New message" only). See V98. */
    @Column(name = "preview_level", nullable = false, length = 8) private String previewLevel = "FULL";

    protected NotificationPreference() {}
    public NotificationPreference(UUID userId) { this.userId = userId; }

    public UUID getUserId() { return userId; }
    public boolean isMessages() { return messages; }
    public boolean isCalls() { return calls; }
    public boolean isGroups() { return groups; }
    public boolean isStatus() { return status; }
    public boolean isCircles() { return circles; }
    public boolean isReminders() { return reminders; }
    public boolean isSecurity() { return security; }
    public boolean isCircleMessages() { return circleMessages; }
    public boolean isCircleMentions() { return circleMentions; }
    public boolean isCircleAnnouncements() { return circleAnnouncements; }
    public boolean isCircleInvites() { return circleInvites; }
    public boolean isChannels() { return channels; }
    public boolean isChannelPreview() { return channelPreview; }
    public void setChannelPreview(Boolean v) { if (v != null) this.channelPreview = v; }

    public void applyMore(Boolean circleMessages, Boolean circleMentions, Boolean circleAnnouncements, Boolean circleInvites, Boolean channels) {
        if (circleMessages != null) this.circleMessages = circleMessages;
        if (circleMentions != null) this.circleMentions = circleMentions;
        if (circleAnnouncements != null) this.circleAnnouncements = circleAnnouncements;
        if (circleInvites != null) this.circleInvites = circleInvites;
        if (channels != null) this.channels = channels;
    }

    /**
     * 23 Dec: whether a chat message in a group may ring. A circle's chats follow the circle switches (an @mention can
     * ring even when circle messages are off); other groups follow the groups switch. Not allowed = a silent wake-up,
     * so the message still arrives.
     */
    public boolean allowsGroupMessage(boolean circleChat, boolean mention) {
        if (circleChat) return circles && (circleMessages || (mention && circleMentions));
        return groups;
    }
    public String getPreviewLevel() { return previewLevel == null ? "FULL" : previewLevel; }
    /** Whether a closed-app message push may carry the chat's name. */
    public boolean showsChatName() { return !"NONE".equals(getPreviewLevel()); }

    public static final java.util.Set<String> PREVIEW_LEVELS = java.util.Set.of("FULL", "NAME", "NONE");
    public void setPreviewLevel(String level) {
        if (level == null) return;
        String v = level.trim().toUpperCase(java.util.Locale.ROOT);
        if (!PREVIEW_LEVELS.contains(v)) throw com.exiwave.common.error.ApiException.badRequest("Unknown notification preview: " + level);
        this.previewLevel = v;
    }

    public void apply(Boolean messages, Boolean calls, Boolean groups, Boolean status, Boolean circles, Boolean reminders, Boolean security) {
        if (messages != null) this.messages = messages;
        if (calls != null) this.calls = calls;
        if (groups != null) this.groups = groups;
        if (status != null) this.status = status;
        if (circles != null) this.circles = circles;
        if (reminders != null) this.reminders = reminders;
        if (security != null) this.security = security;
    }

    /** Whether a push type is enabled. Call cancellations and security events are always delivered. */
    public boolean allows(String type) {
        if (type.startsWith("message.")) return messages;
        if (type.equals("call.cancelled")) return true;
        if (type.startsWith("call.")) return calls;
        if (type.startsWith("group.")) return groups;
        if (type.startsWith("status.")) return status;
        if (type.equals("circle.announcement") || type.equals("circle.item-created")) return circles && circleAnnouncements;
        if (type.equals("circle.added") || type.equals("circle.invite")) return circles && circleInvites;
        if (type.startsWith("circle.")) return circles;
        if (type.startsWith("channel.post") || type.startsWith("channel.status")) return channels;
        if (type.startsWith("reminder.")) return reminders;
        if (type.startsWith("security.")) return true;
        return true;
    }
}
