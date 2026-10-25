package com.exiwave.games.room.engine;

import com.exiwave.games.GameType;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

/**
 * Server-authoritative rules for one multiplayer game. State is an opaque JSON document stored in
 * {@code game_room.state_json}; the engine is the only writer and is stateless itself. All randomness
 * derives from the seed handed to {@link #init} — clients never supply dice, delays or puzzles.
 */
public interface RoomEngine {
    /** A seat at the table. {@code team} is null outside TEAM mode. */
    record Seat(int seat, UUID userId, Integer team) {}

    /**
     * Final standings. {@code ranking} lists seats best first; {@code ranks} gives each seat its 1-based
     * place (equal for team-mates); {@code scores} the game's own points per seat.
     */
    record Result(List<Integer> ranking, Map<Integer, Integer> ranks, Map<Integer, Integer> scores) {
        public int winnerSeat() { return ranking.get(0); }
    }

    GameType type();

    /** Fresh state for these seats; {@code seed} drives every random pick so matches replay in tests. */
    String init(List<Seat> seats, String mode, long seed, Instant now);

    /** Applies {@code payloadJson} for {@code seat}; throws {@link com.exiwave.common.error.ApiException} (invalidState/badRequest) on an illegal action. */
    String apply(String state, int seat, String payloadJson, Instant now);

    /** Advances timers (turn timeouts, round ends). Called every second for PLAYING rooms; returns the same string when nothing changed. */
    String tick(String state, Instant now);

    /** A player walked out: their pieces freeze / answers stop counting; the game may end early. */
    String leave(String state, int seat, Instant now);

    /** Whether {@code seat} may submit an action right now. */
    boolean canAct(String state, int seat);

    /** The state as {@code seat} may see it — secrets (answers, future dice) removed. */
    Object view(String state, int seat);

    /** Present once the match is over. */
    Optional<Result> result(String state);
}
