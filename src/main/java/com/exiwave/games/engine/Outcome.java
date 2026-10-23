package com.exiwave.games.engine;

/** Result of applying a move. {@code winner} is null for an unfinished match or a draw (see {@code finished}). */
public record Outcome(String stateJson, boolean finished, Side winner, int scoreChallenger, int scoreOpponent) {
    public boolean isDraw() { return finished && winner == null; }
}
