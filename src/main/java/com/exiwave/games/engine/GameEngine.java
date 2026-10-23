package com.exiwave.games.engine;

import com.exiwave.games.GameType;

/**
 * Server-side rules for one game. State is an opaque JSON document stored in
 * {@code game_challenge.moves_json}; the engine is the only writer. Engines are stateless.
 */
public interface GameEngine {
    GameType type();

    /** Fresh match state. {@code level} is the challenge level (drives quiz difficulty); {@code seed} makes random picks reproducible in tests. */
    String initialState(int bestOf, int level, long seed);

    /** Applies {@code payloadJson} played by {@code by}. Throws {@link com.exiwave.common.error.ApiException} on an illegal move. */
    Outcome apply(String stateJson, Side by, String payloadJson);

    /** Whether {@code side} may submit a move right now. */
    boolean canAct(String stateJson, Side side);

    /** The state as {@code viewer} is allowed to see it (the other player's secrets removed). */
    Object view(String stateJson, Side viewer);
}
