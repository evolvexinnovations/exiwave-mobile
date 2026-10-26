package com.exiwave.games.room;

/**
 * Rooms are invite-only ({@code PRIVATE}). {@code PUBLIC} survives only on rows created by the retired
 * public matchmaking; nothing creates it any more and {@link #parse} ignores the request value.
 */
public enum RoomVisibility {
    PRIVATE, PUBLIC;

    /** Always {@link #PRIVATE}: playing with strangers is off. */
    public static RoomVisibility parse(String s) { return PRIVATE; }
}
