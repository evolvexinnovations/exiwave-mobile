package com.exiwave.games.room.engine;

import com.exiwave.common.error.ApiException;

/**
 * How strong (and how quick) the computer players of a room are. Stored as its name in
 * {@code game_room.difficulty}; null there means a human-only room.
 * <ul>
 *   <li>thinking delay before any action: EASY 1.2–2.0 s, NORMAL 0.8–1.4 s, HARD 0.5–0.9 s</li>
 *   <li>Blitz: chance of a correct answer and reaction time per round</li>
 *   <li>Ludo: EASY picks a random legal token, NORMAL the engine's heuristic, HARD adds safety/threat awareness</li>
 * </ul>
 */
public enum BotDifficulty {
    EASY(1_200, 2_000, 0.55, 900, 1_600),
    NORMAL(800, 1_400, 0.75, 500, 1_000),
    HARD(500, 900, 0.92, 300, 600);

    public final int minDelayMs, maxDelayMs;
    public final double accuracy;
    public final int minReactionMs, maxReactionMs;

    BotDifficulty(int minDelayMs, int maxDelayMs, double accuracy, int minReactionMs, int maxReactionMs) {
        this.minDelayMs = minDelayMs; this.maxDelayMs = maxDelayMs; this.accuracy = accuracy;
        this.minReactionMs = minReactionMs; this.maxReactionMs = maxReactionMs;
    }

    /** Parses the request value; null/blank → {@code fallback}. */
    public static BotDifficulty parse(String s, BotDifficulty fallback) {
        if (s == null || s.isBlank()) return fallback;
        try { return valueOf(s.trim().toUpperCase()); }
        catch (Exception e) { throw ApiException.badRequest("difficulty must be EASY, NORMAL or HARD."); }
    }
}
