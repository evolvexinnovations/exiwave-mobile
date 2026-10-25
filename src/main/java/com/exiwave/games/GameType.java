package com.exiwave.games;

/**
 * Every game with a rating. Stored as its name in {@code game_challenge.game}, {@code game_room.game}
 * and {@code game_rating.game}. TICTACTOE/RPS/QUIZ are 1v1 challenges; LUDO/BLITZ are played in rooms.
 */
public enum GameType {
    TICTACTOE, RPS, QUIZ, LUDO, BLITZ;

    /** Played in a multiplayer room (see {@code com.exiwave.games.room}) rather than as a 1v1 challenge. */
    public boolean isRoomGame() { return this == LUDO || this == BLITZ; }

    public static GameType parse(String s) {
        try { return valueOf(s.trim().toUpperCase()); }
        catch (Exception e) { throw com.exiwave.common.error.ApiException.badRequest("Unknown game."); }
    }
}
