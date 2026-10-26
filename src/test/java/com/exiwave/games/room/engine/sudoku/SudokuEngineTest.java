package com.exiwave.games.room.engine.sudoku;

import com.exiwave.common.error.ApiException;
import com.exiwave.games.engine.Json;
import com.exiwave.games.room.engine.RoomEngine.Result;
import com.exiwave.games.room.engine.RoomEngine.Seat;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class SudokuEngineTest {
    private final SudokuEngine engine = new SudokuEngine();
    private final Instant t0 = Instant.parse("2026-10-26T09:00:00Z");
    private final List<Seat> three = List.of(new Seat(0, UUID.randomUUID(), null), new Seat(1, UUID.randomUUID(), null), new Seat(2, UUID.randomUUID(), null));

    private static String cell(int i, int v) { return "{\"r\":" + i / 9 + ",\"c\":" + i % 9 + ",\"v\":" + v + "}"; }
    private JsonNode view(String s, int seat) { return Json.MAPPER.valueToTree(engine.view(s, seat)); }
    private static int firstEmpty(ObjectNode st, int seat, int from) {
        String b = st.path("boards").path(String.valueOf(seat)).asText();
        for (int i = from; i < 81; i++) if (b.charAt(i) == '0') return i;
        return -1;
    }
    private static int solved(ObjectNode st, int i) { return st.path("solution").asText().charAt(i) - '0'; }

    /** Fills every empty cell of {@code seat} correctly, one second apart. */
    private String complete(String s, int seat, Instant from) {
        Instant now = from;
        while (true) {
            ObjectNode st = Json.read(s);
            int i = firstEmpty(st, seat, 0);
            if (i < 0) return s;
            now = now.plusSeconds(1);
            s = engine.apply(s, seat, cell(i, solved(st, i)), now);
        }
    }

    @Test
    void initHidesTheSolutionAndSharesOnePuzzle() {
        String s = engine.init(three, "HARD", 11L, t0);
        ObjectNode st = Json.read(s);
        assertThat(st.get("givens").asText().chars().filter(c -> c != '0').count()).isEqualTo(26);
        JsonNode v = view(s, 1);
        assertThat(v.toString()).doesNotContain(st.get("solution").asText());
        assertThat(v.has("solution")).isFalse();
        assertThat(v.get("difficulty").asText()).isEqualTo("HARD");
        assertThat(v.get("startedAt").asLong()).isEqualTo(t0.toEpochMilli());
        assertThat(v.get("givens").asText()).isEqualTo(st.get("givens").asText());
        assertThat(v.get("mine").get("board").asText()).isEqualTo(st.get("givens").asText());
        assertThat(v.get("mine").get("hintsLeft").asInt()).isEqualTo(3);
        assertThat(v.get("mine").get("mistakes").asInt()).isZero();
        assertThat(v.get("mine").get("elapsedMs").isNull()).isTrue();
        assertThat(v.get("others")).hasSize(2);
        assertThat(v.get("others").get(0).get("seat").asInt()).isZero();
        assertThat(view(s, 7).get("mine").isNull()).isTrue();
        for (int seat = 0; seat < 3; seat++) assertThat(engine.canAct(s, seat)).isTrue();
        assertThat(engine.canAct(s, 3)).isFalse();
        assertThat(engine.result(s)).isEmpty();
        assertThat(engine.init(List.of(three.get(0)), null, 5L, t0)).contains("\"difficulty\":\"NORMAL\"");
        assertThatThrownBy(() -> engine.init(List.of(), "EASY", 1L, t0)).isInstanceOf(ApiException.class);
    }

    @Test
    void mistakesAreCountedNeverStoredAndThreeEliminate() {
        String s = engine.init(three, "EASY", 3L, t0);
        ObjectNode st = Json.read(s);
        int i = firstEmpty(st, 0, 0);
        int right = solved(st, i), wrong = right == 9 ? 1 : right + 1;
        int given = st.get("givens").asText().indexOf('1');
        assertThatThrownBy(() -> engine.apply(s, 0, cell(given, 1), t0)).hasMessageContaining("given");
        assertThatThrownBy(() -> engine.apply(s, 0, "{\"r\":9,\"c\":0,\"v\":1}", t0)).hasMessageContaining("out of range");
        assertThatThrownBy(() -> engine.apply(s, 0, "{\"nope\":true}", t0)).hasMessageContaining("Send");
        assertThat(engine.apply(s, 0, cell(i, 0), t0)).isEqualTo(s);                                  // clearing an empty cell: no-op

        String one = engine.apply(s, 0, cell(i, wrong), t0.plusSeconds(1));
        JsonNode v = view(one, 0);
        assertThat(v.get("mine").get("mistakes").asInt()).isEqualTo(1);
        assertThat(v.get("mine").get("board").asText().charAt(i)).isEqualTo('0');                     // the wrong digit is not kept
        assertThat(v.get("mine").get("last").get("ok").asBoolean()).isFalse();
        assertThat(v.get("mine").get("last").get("v").asInt()).isEqualTo(wrong);
        assertThat(v.toString()).doesNotContain("\"solution\"");
        assertThat(view(one, 1).get("others").get(0).get("mistakes").asInt()).isEqualTo(1);           // others see the counter
        String two = engine.apply(one, 0, cell(i, wrong), t0.plusSeconds(2));
        String out = engine.apply(two, 0, cell(i, wrong), t0.plusSeconds(3));
        assertThat(view(out, 0).get("mine").get("eliminated").asBoolean()).isTrue();
        assertThat(engine.canAct(out, 0)).isFalse();
        assertThat(engine.canAct(out, 1)).isTrue();
        assertThat(engine.result(out)).isEmpty();                                                       // two others still race
        assertThatThrownBy(() -> engine.apply(out, 0, cell(i, right), t0)).hasMessageContaining("out of this race");

        String filled = engine.apply(out, 1, cell(i, right), t0.plusSeconds(4));
        assertThat(view(filled, 1).get("mine").get("board").asText().charAt(i)).isEqualTo((char) ('0' + right));
        assertThat(view(filled, 1).get("mine").get("last").get("ok").asBoolean()).isTrue();
        assertThatThrownBy(() -> engine.apply(filled, 1, cell(i, right), t0)).hasMessageContaining("already filled");
        assertThat(view(filled, 0).get("others").get(0).get("filled").asInt()).isEqualTo(1);
    }

    @Test
    void hintsRevealACellCostThirtySecondsAndAreLimitedToThree() {
        String s = engine.init(three, "NORMAL", 21L, t0);
        String h = s;
        for (int n = 1; n <= 3; n++) {
            h = engine.apply(h, 2, "{\"hint\":true}", t0.plusSeconds(n));
            JsonNode v = view(h, 2);
            assertThat(v.get("mine").get("hintsLeft").asInt()).isEqualTo(3 - n);
            assertThat(v.get("mine").get("last").get("hint").asBoolean()).isTrue();
            assertThat(v.get("mine").get("last").get("ok").asBoolean()).isTrue();
            int r = v.get("mine").get("last").get("r").asInt(), c = v.get("mine").get("last").get("c").asInt();
            ObjectNode st = Json.read(h);
            assertThat(st.get("boards").get("2").asText().charAt(r * 9 + c)).isEqualTo(st.get("solution").asText().charAt(r * 9 + c));
            assertThat(st.get("givens").asText().charAt(r * 9 + c)).isEqualTo('0');
            assertThat(st.get("mistakes").get("2").asInt()).isZero();
        }
        String exhausted = h;
        assertThatThrownBy(() -> engine.apply(exhausted, 2, "{\"hint\":true}", t0)).hasMessageContaining("No hints left");
        assertThat(engine.apply(s, 2, "{\"hint\":true}", t0.plusSeconds(1))).isEqualTo(engine.apply(s, 2, "{\"hint\":true}", t0.plusSeconds(1)));   // seeded pick
        // the penalty shows in the elapsed time once done
        String done = complete(h, 2, t0.plusSeconds(3));
        ObjectNode st = Json.read(done);
        long finished = st.get("finishedAt").get("2").asLong();
        assertThat(view(done, 2).get("mine").get("elapsedMs").asLong()).isEqualTo(finished - t0.toEpochMilli() + 3 * SudokuEngine.HINT_PENALTY_MS);
    }

    @Test
    void theRaceEndsWhenSomeoneCompletesAndRanksByFinishThenMistakesThenFilled() {
        String s = engine.init(three, "EASY", 8L, t0);
        ObjectNode st = Json.read(s);
        int a = firstEmpty(st, 0, 0), b = firstEmpty(st, 0, a + 1), c = firstEmpty(st, 0, b + 1);
        int wrongA = solved(st, a) == 9 ? 1 : solved(st, a) + 1;
        // seat 1: two correct cells, one mistake; seat 2: one correct cell, no mistakes
        s = engine.apply(s, 1, cell(a, solved(st, a)), t0.plusSeconds(1));
        s = engine.apply(s, 1, cell(b, solved(st, b)), t0.plusSeconds(2));
        s = engine.apply(s, 1, cell(c, wrongA == solved(st, c) ? (wrongA == 9 ? 1 : wrongA + 1) : wrongA), t0.plusSeconds(3));
        s = engine.apply(s, 2, cell(a, solved(st, a)), t0.plusSeconds(4));
        assertThat(engine.result(s)).isEmpty();
        String done = complete(s, 0, t0.plusSeconds(5));
        JsonNode v = view(done, 0);
        assertThat(v.get("mine").get("done").asBoolean()).isTrue();
        assertThat(v.get("result").get("winnerSeat").asInt()).isZero();
        assertThat(v.get("result").get("ranking")).extracting(JsonNode::asInt).containsExactly(0, 2, 1);     // fewest mistakes beats more cells
        Result r = engine.result(done).orElseThrow();
        assertThat(r.winnerSeat()).isZero();
        assertThat(r.ranks()).containsEntry(0, 1).containsEntry(2, 2).containsEntry(1, 3);
        assertThat(r.scores().get(0)).isEqualTo(81 - 40);
        assertThat(r.scores().get(1)).isEqualTo(2);
        assertThat(engine.canAct(done, 1)).isFalse();
        assertThatThrownBy(() -> engine.apply(done, 1, cell(c, solved(st, c)), t0)).hasMessageContaining("over");
        assertThat(engine.tick(done, t0.plusSeconds(10_000))).isSameAs(done);
    }

    @Test
    void allEliminatedOrLeftEndsTheRaceWithoutAWinnerAndSoloEndsOnCompletion() {
        String s = engine.init(three.subList(0, 2), "NORMAL", 99L, t0);
        ObjectNode st = Json.read(s);
        int i = firstEmpty(st, 0, 0);
        int wrong = solved(st, i) == 9 ? 1 : solved(st, i) + 1;
        for (int n = 0; n < 3; n++) s = engine.apply(s, 0, cell(i, wrong), t0.plusSeconds(n));
        assertThat(engine.result(s)).isEmpty();
        String left = engine.leave(s, 1, t0.plusSeconds(5));
        Result r = engine.result(left).orElseThrow();
        assertThat(view(left, 0).get("result").get("winnerSeat").isNull()).isTrue();
        assertThat(r.ranking()).containsExactly(0, 1);                                                   // the leaver ranks last
        assertThat(view(left, 0).get("others").get(0).get("left").asBoolean()).isTrue();
        assertThat(engine.leave(left, 1, t0)).isEqualTo(left);

        String solo = engine.init(List.of(three.get(0)), "EASY", 5L, t0);
        assertThat(view(solo, 0).get("others")).isEmpty();
        String done = complete(solo, 0, t0);
        assertThat(view(done, 0).get("mine").get("done").asBoolean()).isTrue();
        assertThat(view(done, 0).get("result").get("winnerSeat").asInt()).isZero();
        assertThat(view(done, 0).get("mine").get("elapsedMs").asLong()).isEqualTo(41_000);
        assertThat(engine.result(done).orElseThrow().ranks()).containsEntry(0, 1);

        // an idle match is closed by the ticker after half an hour
        String idle = engine.init(List.of(three.get(0)), "EASY", 5L, t0);
        assertThat(engine.tick(idle, t0.plus(SudokuEngine.MAX_IDLE).minusSeconds(1))).isSameAs(idle);
        assertThat(engine.result(engine.tick(idle, t0.plus(SudokuEngine.MAX_IDLE)))).isPresent();
    }
}
