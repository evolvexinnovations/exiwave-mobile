package com.exiwave.games.room;

import com.exiwave.common.error.ApiException;
import com.exiwave.games.GameType;

/** Ludo variants: CLASSIC (4 tokens, 6 to leave base), QUICK (2 tokens, leave base on any roll), TEAM (4 players, seats 0+2 vs 1+3). Every other game is CLASSIC only. */
public enum RoomMode {
    CLASSIC, QUICK, TEAM;

    public static RoomMode parse(GameType game, String s) {
        RoomMode m;
        if (s == null || s.isBlank()) m = CLASSIC;
        else {
            try { m = valueOf(s.trim().toUpperCase()); }
            catch (Exception e) { throw ApiException.badRequest("mode must be CLASSIC, QUICK or TEAM."); }
        }
        if (game != GameType.LUDO && m != CLASSIC) throw ApiException.badRequest(game.name().charAt(0) + game.name().substring(1).toLowerCase() + " has no " + m + " mode.");
        return m;
    }
}
