package com.exiwave.groups;

/**
 * Centralised defaults for group settings (documented in docs/group-settings.md). New groups start
 * private: nobody can see who read a message, read receipts are not even collected, timestamps are
 * hidden. Delivery information and typing/recording indicators are on. Only admins add members.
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

    public static final boolean SHOW_READ_RECEIPTS = false;
    public static final boolean TRACK_READ_RECEIPTS = false;
    public static final boolean SHOW_READ_TIMESTAMPS = false;
    public static final boolean SHOW_DELIVERY_INFO = true;
    public static final boolean SHOW_TYPING = true;
    public static final boolean SHOW_RECORDING = true;
    /** Who can send messages: all members. */
    public static final boolean ONLY_ADMINS_POST = false;
    /** Who can add / invite members: admins only. */
    public static final boolean ONLY_ADMINS_ADD = true;
}
