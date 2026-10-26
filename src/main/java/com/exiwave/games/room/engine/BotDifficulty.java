package com.exiwave.games.room.engine;

import com.exiwave.common.error.ApiException;

/**
 * How strong (and how quick) the computer players of a room are. Stored as its name in
 * {@code game_room.difficulty}; null there means a human-only room (for Sudoku it is always set: it
 * also picks the puzzle's clue count).
 * <ul>
 *   <li>thinking delay before any action: EASY 1.2–2.0 s, NORMAL 0.8–1.4 s, HARD 0.5–0.9 s</li>
 *   <li>Blitz (retired): chance of a correct answer and reaction time per round</li>
 *   <li>Ludo: EASY picks a random legal token, NORMAL the engine's heuristic, HARD adds safety/threat awareness</li>
 *   <li>Chess: search depth 1 / 2 / 3 (EASY also plays a random legal move a quarter of the time)</li>
 *   <li>Sudoku: one correct cell every EASY 9–14 s / NORMAL 6–9 s / HARD 3.5–5 s; EASY slips up on a few entries (never a third mistake)</li>
 * </ul>
 */
public enum BotDifficulty {
    EASY(1_200, 2_000, 0.55, 900, 1_600, 9_000, 14_000, 0.06),
    NORMAL(800, 1_400, 0.75, 500, 1_000, 6_000, 9_000, 0.0),
    HARD(500, 900, 0.92, 300, 600, 3_500, 5_000, 0.0);

    public final int minDelayMs, maxDelayMs;
    public final double accuracy;
    public final int minReactionMs, maxReactionMs;
    public final int sudokuMinMs, sudokuMaxMs;
    public final double sudokuMistakeChance;

    BotDifficulty(int minDelayMs, int maxDelayMs, double accuracy, int minReactionMs, int maxReactionMs,
                  int sudokuMinMs, int sudokuMaxMs, double sudokuMistakeChance) {
        this.minDelayMs = minDelayMs; this.maxDelayMs = maxDelayMs; this.accuracy = accuracy;
        this.minReactionMs = minReactionMs; this.maxReactionMs = maxReactionMs;
        this.sudokuMinMs = sudokuMinMs; this.sudokuMaxMs = sudokuMaxMs; this.sudokuMistakeChance = sudokuMistakeChance;
    }

    /** Parses the request value; null/blank → {@code fallback}. */
    public static BotDifficulty parse(String s, BotDifficulty fallback) {
        if (s == null || s.isBlank()) return fallback;
        try { return valueOf(s.trim().toUpperCase()); }
        catch (Exception e) { throw ApiException.badRequest("difficulty must be EASY, NORMAL or HARD."); }
    }
}
