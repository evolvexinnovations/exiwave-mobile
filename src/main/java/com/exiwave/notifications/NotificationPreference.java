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
        if (type.startsWith("circle.")) return circles;
        if (type.startsWith("reminder.")) return reminders;
        if (type.startsWith("security.")) return true;
        return true;
    }
}
