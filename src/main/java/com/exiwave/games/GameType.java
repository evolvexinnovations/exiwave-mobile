package com.exiwave.games;

import com.exiwave.common.error.ApiException;

/**
 * Every game with a rating. Stored as its name in {@code game_challenge.game}, {@code game_room.game}
 * and {@code game_rating.game}. TICTACTOE/RPS are 1v1 challenges; LUDO/CHESS/SUDOKU are played in rooms.
 * QUIZ and BLITZ are {@linkplain #isRetired() retired}: nothing new can be started, but finished rows
 * still load for history and ratings.
 */
public enum GameType {
    TICTACTOE, RPS, QUIZ, LUDO, BLITZ, CHESS, SUDOKU;

    /** Played in a multiplayer room (see {@code com.exiwave.games.room}) rather than as a 1v1 challenge. */
    public boolean isRoomGame() { return this == LUDO || this == BLITZ || this == CHESS || this == SUDOKU; }

    /** No longer in the catalog: {@link #parse} refuses it, existing matches remain readable. */
    public boolean isRetired() { return this == BLITZ || this == QUIZ; }

    /** Parses a client-supplied game name; unknown → 400 "Unknown game.", retired → 400 "This game has been retired.". */
    public static GameType parse(String s) {
        GameType g;
        try { g = valueOf(s.trim().toUpperCase()); }
        catch (Exception e) { throw ApiException.badRequest("Unknown game."); }
        if (g.isRetired()) throw ApiException.badRequest("This game has been retired.");
        return g;
    }
}
