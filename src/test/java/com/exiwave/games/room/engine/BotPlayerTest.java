package com.exiwave.games.room.engine;

import com.exiwave.common.security.BotUsers;
import com.exiwave.games.GameType;
import com.exiwave.games.engine.Json;
import com.exiwave.games.room.engine.RoomEngine.Seat;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** The bots' decisions in isolation: HARD Ludo heuristics, EASY determinism, Blitz answer shape and accuracy. */
class BotPlayerTest {
    private static final long SEED = 20261026L;
    private final Instant t0 = Instant.parse("2026-10-26T09:00:00Z");
    private final UUID alice = UUID.randomUUID();
    private final LudoEngine ludo = new LudoEngine();
    private final BotPlayer bots = new BotPlayer(ludo, new com.exiwave.games.room.engine.chess.ChessEngine(), new com.exiwave.games.room.engine.sudoku.SudokuEngine());

    @Test
    void hardLudoBotPrefersSafeSquaresAndAvoidsStoppingInFrontOfAnOpponent() {
        String init = ludo.init(List.of(new Seat(0, alice, null), new Seat(1, BotUsers.ALL.get(0).id(), null)), "CLASSIC", SEED, t0);
        // seat 0 to move with a 3: token 0 (at 5) would land on the star at 8 (safe); token 1 (at 15) on 18 (open track, further along)
        ObjectNode s = Json.read(init);
        ArrayNode mine = s.withObject("tokens").withArray("0");
        mine.set(0, 5); mine.set(1, 15);
        ArrayNode legal = s.putArray("legalTokens"); legal.add(0); legal.add(1);
        assertThat(ludo.bestToken(s, 0, 3, legal)).isEqualTo(1);                             // NORMAL: furthest token
        assertThat(bots.hardToken(s, 0, 3, legal)).isEqualTo(0);                              // HARD: the safe square

        // token 0 (at 2) → 5, quiet; token 1 (at 20) → 23, where an opponent on absolute 20 could hit it with a 3
        mine.set(0, 2); mine.set(1, 20);
        s.withObject("tokens").withArray("1").set(0, 7);                                      // seat 1 relative 7 = absolute 20
        assertThat(ludo.threatened(s, 0, 23)).isTrue();
        assertThat(ludo.threatened(s, 0, 5)).isFalse();
        assertThat(ludo.bestToken(s, 0, 3, legal)).isEqualTo(1);
        assertThat(bots.hardToken(s, 0, 3, legal)).isEqualTo(0);

        // but a capture still beats caution, and a token under threat is moved away first
        s.withObject("tokens").withArray("1").set(0, 10);                                     // opponent on absolute 23: token 1 can take it
        assertThat(bots.hardToken(s, 0, 3, legal)).isEqualTo(1);
        s.withObject("tokens").withArray("1").set(0, 2);                                      // opponent on absolute 15, five behind token 1 (abs 20); 23 is out of its reach
        mine.set(0, 30);                                                                      // token 0 → 33: quiet, further along
        assertThat(ludo.threatened(s, 0, 20)).isTrue();
        assertThat(bots.hardToken(s, 0, 3, legal)).isEqualTo(1);
    }

    @Test
    void easyLudoBotPicksAmongLegalTokensDeterministically() {
        String init = ludo.init(List.of(new Seat(0, alice, null), new Seat(1, BotUsers.ALL.get(0).id(), null)), "QUICK", SEED, t0);
        ObjectNode s = Json.read(init);
        s.put("turnSeat", 1); s.put("phase", "MOVE"); s.put("dice", 4); s.put("rolls", 3);
        ArrayNode legal = s.putArray("legalTokens"); legal.add(0); legal.add(1);
        String st = Json.write(s);
        BotPlayer.Move a = bots.plan(GameType.LUDO, st, 1, BotDifficulty.EASY).orElseThrow();
        assertThat(a.payload()).matches("\\{\"token\":[01]}");
        assertThat(bots.plan(GameType.LUDO, st, 1, BotDifficulty.EASY)).contains(a);
        assertThat(a.dueAt().toEpochMilli() - t0.toEpochMilli()).isBetween(1_200L, 2_000L);
    }

    @Test
    void blitzBotAnswersCarryTheSampledReactionAndCorrectnessRate() {
        BlitzEngine blitz = new BlitzEngine();
        List<Seat> seats = List.of(new Seat(0, alice, null), new Seat(1, BotUsers.ALL.get(0).id(), null));
        int correct = 0, n = 0;
        for (long seed = 1; seed <= 40; seed++) {
            ObjectNode s = Json.read(blitz.init(seats, "CLASSIC", seed, t0));
            s.put("phase", "PLAY");
            String st = Json.write(s);
            BotPlayer.Move m = bots.plan(GameType.BLITZ, st, 1, BotDifficulty.HARD).orElseThrow();
            ObjectNode payload = Json.read(m.payload());
            assertThat(payload.path("round").asInt()).isEqualTo(1);
            assertThat(payload.path("ms").asLong()).isBetween(300L, 600L);
            JsonNode puzzle = s.withArray("puzzles").get(0);
            boolean right = switch (puzzle.path("sub").asText()) {
                case "LIGHTNING_TAP" -> m.dueAt().toEpochMilli() >= s.path("roundOpensAt").asLong() + puzzle.path("greenDelayMs").asLong();
                case "MEMORY_RUSH" -> payload.path("answer").asText().equals(puzzle.path("answer").asText());
                default -> payload.path("answer").asInt() == puzzle.path("answer").asInt();
            };
            if (right) correct++;
            n++;
            // and the engine accepts it as a seat-based action
            String applied = blitz.apply(st, 1, m.payload(), m.dueAt());
            assertThat(Json.read(applied).path("answers").has("1")).isTrue();
            assertThat(bots.plan(GameType.BLITZ, applied, 1, BotDifficulty.HARD)).isEmpty();   // one answer per round
        }
        assertThat(correct / (double) n).isBetween(0.8, 1.0);
    }
}
