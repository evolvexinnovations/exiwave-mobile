package com.exiwave.official;

import java.util.UUID;

/**
 * The reserved "ExiWave" system account and its official Channel (see V93__official_announcements.sql),
 * used by App Admin to post feature announcements that reach every user - a Channel post (Channels are
 * already not end-to-end) and an EVERYONE-audience Status update (StatusVisibility/StatusService
 * special-case this one account; ordinary users can never set that audience themselves).
 */
public final class OfficialAccount {
    private OfficialAccount() {}

    public static final UUID USER_ID = UUID.fromString("00000000-0000-0000-0000-00000000ff1c");
    public static final UUID CHANNEL_ID = UUID.fromString("00000000-0000-0000-0000-00000000ff1d");

    /** Status audience value reserved for this account; never accepted from the public create-status endpoint. */
    public static final String STATUS_AUDIENCE_EVERYONE = "EVERYONE";
}
