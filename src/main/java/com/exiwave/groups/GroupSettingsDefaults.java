package com.exiwave.groups;

/**
 * Centralised defaults for group settings (documented in docs/group-settings.md). Since the 23 Nov 2026
 * tester round (row 81) new groups behave like WhatsApp: Message info shows who read a message and when
 * ("Delivered to" → "Read by"). Admins can still turn read receipts off per group, and a member's personal
 * read-receipt setting still wins. Delivery information and typing/recording indicators are on. Only admins add members.
 *
 * <p>Distinctions (deliberate):
 * <ul>
 *   <li>Delivery information (DELIVERED/PERSISTED) is independent of read receipts.</li>
 *   <li>{@code trackReadReceipts=false} means the server does not record READ for group messages at all.</li>
 *   <li>{@code showReadReceipts=false} means no per-reader READ information leaves the server, even if tracked.</li>
 *   <li>Read timestamps are only included when receipts are reported AND {@code showReadTimestamps} is on.</li>
 *   <li>No aggregate "read by N" counts are produced, so individual reading behaviour cannot be inferred.</li>
 *   <li>Personal settings always win: a member whose personal read receipts are off is never reported as a reader.</li>
 * </ul>
 */
public final class GroupSettingsDefaults {
    private GroupSettingsDefaults() {}

    public static final boolean SHOW_READ_RECEIPTS = true;
    public static final boolean TRACK_READ_RECEIPTS = true;
    public static final boolean SHOW_READ_TIMESTAMPS = true;
    public static final boolean SHOW_DELIVERY_INFO = true;
    public static final boolean SHOW_TYPING = true;
    public static final boolean SHOW_RECORDING = true;
    /** Who can send messages: all members. */
    public static final boolean ONLY_ADMINS_POST = false;
    /** Who can add / invite members: admins only. */
    public static final boolean ONLY_ADMINS_ADD = true;
}
