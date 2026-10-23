package com.exiwave.games;

/** The games a challenge can be issued for. Stored as its name in {@code game_challenge.game} / {@code game_rating.game}. */
public enum GameType {
    TICTACTOE, RPS, QUIZ;

    public static GameType parse(String s) {
        try { return valueOf(s.trim().toUpperCase()); }
        catch (Exception e) { throw com.exiwave.common.error.ApiException.badRequest("Unknown game."); }
    }
}
