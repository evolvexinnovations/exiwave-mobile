package com.exiwave.games.room;

/** PRIVATE rooms are invite-only; PUBLIC lobbies can be joined by anyone with a free seat (matchmaking creates these). */
public enum RoomVisibility {
    PRIVATE, PUBLIC;

    public static RoomVisibility parse(String s) {
        if (s == null || s.isBlank()) return PRIVATE;
        try { return valueOf(s.trim().toUpperCase()); }
        catch (Exception e) { throw com.exiwave.common.error.ApiException.badRequest("visibility must be PRIVATE or PUBLIC."); }
    }
}
