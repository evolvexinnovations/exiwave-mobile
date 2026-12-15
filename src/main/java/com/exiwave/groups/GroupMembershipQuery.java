package com.exiwave.groups;

import java.util.List;
import java.util.UUID;

/** Read-only membership facts for messaging, calls and transfer. */
public interface GroupMembershipQuery {
    boolean isMember(UUID groupId, UUID userId);
    /** Active member ids of a group (bounded by the group size limit). */
    List<UUID> memberIds(UUID groupId);
    /** True if {@code userId} may post to the group (member, and admin if the group restricts posting). */
    boolean canPost(UUID groupId, UUID userId);

    /** 12 Dec: true if the two people are in at least one group together (see MessagingService.keyBundles). */
    default boolean shareGroup(UUID a, UUID b) { return false; }

    /**
     * Effective privacy/activity policy of a group, read by messaging (receipts) and realtime (typing).
     * Unknown/deleted groups return {@link GroupPrivacy#CLOSED} (nothing collected, nothing shown).
     */
    default GroupPrivacy privacy(UUID groupId) { return GroupPrivacy.DEFAULTS; }

    /**
     * @param collectReads    READ acknowledgements are recorded for this group's messages.
     * @param reportReads     per-reader READ receipts may be sent to the message sender.
     * @param readTimestamps  READ receipts may carry their time.
     * @param deliveryInfo    per-recipient DELIVERED/PERSISTED receipts may be sent to the sender.
     * @param typing          typing indicators may be relayed.
     * @param recording       "recording a voice message" indicators may be relayed.
     */
    record GroupPrivacy(boolean collectReads, boolean reportReads, boolean readTimestamps, boolean deliveryInfo, boolean typing, boolean recording) {
        public static final GroupPrivacy DEFAULTS = new GroupPrivacy(GroupSettingsDefaults.TRACK_READ_RECEIPTS,
                GroupSettingsDefaults.TRACK_READ_RECEIPTS && GroupSettingsDefaults.SHOW_READ_RECEIPTS,
                GroupSettingsDefaults.TRACK_READ_RECEIPTS && GroupSettingsDefaults.SHOW_READ_RECEIPTS && GroupSettingsDefaults.SHOW_READ_TIMESTAMPS,
                GroupSettingsDefaults.SHOW_DELIVERY_INFO, GroupSettingsDefaults.SHOW_TYPING, GroupSettingsDefaults.SHOW_RECORDING);
        public static final GroupPrivacy CLOSED = new GroupPrivacy(false, false, false, false, false, false);
    }
}
