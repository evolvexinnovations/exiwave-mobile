package com.exiwave.games.room.engine;

import com.exiwave.games.engine.Json;
import com.exiwave.games.room.engine.RoomEngine.Seat;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * Written from the PIT run of 26 Nov 2026: each test pins a Ludo rule that a surviving mutant showed was
 * unchecked — captures (never teammates, never the home column), "I'm back", who may act, how a match ends
 * and is ranked (free-for-all and teams), and the robot's move preference.
 */
class LudoRulesMutationTest {
    private final LudoEngine engine = new LudoEngine();
    private final Instant t0 = Instant.parse("2026-11-26T10:00:00Z");

    private static List<Seat> humans(int... seats) {
        return java.util.Arrays.stream(seats).mapToObj(i -> new Seat(i, UUID.randomUUID(), null)).toList();
    }
    private static ObjectNode node(String s) { return Json.read(s); }
    private static List<Integer> ints(JsonNode arr) { List<Integer> o = new ArrayList<>(); arr.forEach(n -> o.add(n.asInt())); return o; }

    /** Puts {@code seat} in the MOVE phase with dice {@code d} and the given legal tokens. */
    private static void toMove(ObjectNode s, int seat, int d, int... legal) {
        s.put("turnSeat", seat);
        s.put("phase", "MOVE");
        s.put("dice", d);
        ArrayNode l = s.putArray("legalTokens");
        for (int i : legal) l.add(i);
    }
    private static void tokens(ObjectNode s, int seat, int... pos) {
        ArrayNode t = s.withObject("tokens").putArray(String.valueOf(seat));
        for (int p : pos) t.add(p);
    }

    // ------------------------------------------------------------------ captures

    @Test
    void landingOnAnOpponentSendsItHomeAndGivesAnotherTurn() {
        ObjectNode s = node(engine.init(humans(0, 1), "CLASSIC", 3L, t0));
        tokens(s, 0, 2, -1, -1, -1);
        tokens(s, 1, 44, -1, -1, -1);                     // seat 1 relative 44 = absolute 5
        assertThat(LudoEngine.absolute(1, 44)).isEqualTo(LudoEngine.absolute(0, 5));
        toMove(s, 0, 3, 0);
        ObjectNode a = node(engine.apply(Json.write(s), 0, "{\"token\":0}", t0));
        assertThat(a.withObject("tokens").withArray("1").get(0).asInt()).isEqualTo(-1);
        assertThat(a.withObject("tokens").withArray("0").get(0).asInt()).isEqualTo(5);
        assertThat(a.withArray("log").findValuesAsText("t")).contains("capture");
        assertThat(a.path("turnSeat").asInt()).isZero();   // a capture earns another roll
        assertThat(a.path("phase").asText()).isEqualTo("ROLL");
    }

    @Test
    void tokensInTheHomeColumnAreNeverCaptured_andAPlainMovePassesTheTurn() {
        ObjectNode s = node(engine.init(humans(0, 1), "CLASSIC", 3L, t0));
        tokens(s, 0, 9, -1, -1, -1);
        tokens(s, 1, 51, -1, -1, -1);                     // relative 51 is inside seat 1's home column (absolute 12 by formula)
        assertThat(LudoEngine.absolute(1, 51)).isEqualTo(LudoEngine.absolute(0, 12));
        toMove(s, 0, 3, 0);
        ObjectNode a = node(engine.apply(Json.write(s), 0, "{\"token\":0}", t0));
        assertThat(a.withObject("tokens").withArray("1").get(0).asInt()).isEqualTo(51);
        assertThat(a.withArray("log").findValuesAsText("t")).doesNotContain("capture");
        assertThat(a.path("turnSeat").asInt()).isEqualTo(1);
    }

    @Test
    void teammatesAreNeverCapturedButOpponentsOnTheSameSquareAre() {
        ObjectNode s = node(engine.init(humans(0, 1, 2, 3), "TEAM", 3L, t0));
        tokens(s, 0, 2, -1, -1, -1);
        tokens(s, 2, 31, -1, -1, -1);                     // teammate (seat 2) on absolute 5
        tokens(s, 3, 18, -1, -1, -1);                     // opponent (seat 3) on absolute 5
        assertThat(LudoEngine.absolute(2, 31)).isEqualTo(5);
        assertThat(LudoEngine.absolute(3, 18)).isEqualTo(5);
        toMove(s, 0, 3, 0);
        ObjectNode a = node(engine.apply(Json.write(s), 0, "{\"token\":0}", t0));
        assertThat(a.withObject("tokens").withArray("2").get(0).asInt()).isEqualTo(31);
        assertThat(a.withObject("tokens").withArray("3").get(0).asInt()).isEqualTo(-1);
    }

    // ------------------------------------------------------------------ "I'm back" and who may act

    @Test
    void imBackClearsAwayAndTheRobotCount_andRestartsTheClockOnlyOnYourTurn() {
        ObjectNode s = node(engine.init(humans(0, 1), "CLASSIC", 3L, t0));
        s.withArray("away").add(0);
        s.withObject("robotTurns").put("0", 2);
        s.put("turnSeat", 0);
        Instant later = t0.plusSeconds(100);
        ObjectNode a = node(engine.apply(Json.write(s), 0, "{\"back\":true}", later));
        assertThat(ints(a.withArray("away"))).doesNotContain(0);
        assertThat(a.withObject("robotTurns").has("0")).isFalse();
        assertThat(a.path("turnEndsAt").asLong()).isEqualTo(later.plusSeconds(LudoEngine.TURN_SECONDS).toEpochMilli());
        assertThat(a.withArray("log").findValuesAsText("t")).contains("back");

        // not their turn: away cleared, but the current player's clock is untouched
        s.put("turnSeat", 1);
        long ends = s.path("turnEndsAt").asLong();
        ObjectNode b = node(engine.apply(Json.write(s), 0, "{\"back\":true}", later));
        assertThat(ints(b.withArray("away"))).doesNotContain(0);
        assertThat(b.path("turnEndsAt").asLong()).isEqualTo(ends);

        // only a leftover robot count (not away): still cleared
        ObjectNode c0 = node(engine.init(humans(0, 1), "CLASSIC", 3L, t0));
        c0.withObject("robotTurns").put("0", 1);
        ObjectNode c = node(engine.apply(Json.write(c0), 0, "{\"back\":true}", later));
        assertThat(c.withObject("robotTurns").has("0")).isFalse();
        assertThat(c.withArray("log").findValuesAsText("t")).doesNotContain("back");

        // nothing to undo: the state is returned unchanged
        String fresh = engine.init(humans(0, 1), "CLASSIC", 3L, t0);
        assertThat(engine.apply(fresh, 0, "{\"back\":true}", later)).isEqualTo(fresh);
    }

    @Test
    void onlyTheActivePlayerStillAtTheTableCanAct() {
        String s = engine.init(humans(0, 1, 2), "CLASSIC", 3L, t0);
        assertThat(engine.canAct(s, 0)).isTrue();
        assertThat(engine.canAct(s, 1)).isFalse();
        ObjectNode left = node(s);
        left.withArray("left").add(0);
        assertThat(engine.canAct(Json.write(left), 0)).isFalse();
        ObjectNode done = node(s);
        done.put("phase", "DONE");
        assertThat(engine.canAct(Json.write(done), 0)).isFalse();
        assertThatThrownBy(() -> engine.apply(s, 1, "{\"roll\":true}", t0)).hasMessageContaining("Not your turn");
        ObjectNode elim = node(s);
        elim.withArray("eliminated").add(0);
        assertThatThrownBy(() -> engine.apply(Json.write(elim), 0, "{\"roll\":true}", t0)).hasMessageContaining("eliminated");
        assertThatThrownBy(() -> engine.apply(Json.write(left), 0, "{\"roll\":true}", t0)).hasMessageContaining("left");
    }

    // ------------------------------------------------------------------ end of match and ranking

    @Test
    void lastPlayerStandingEnds_rankingIsFinishedThenActiveThenLeaversLastOutFirst() {
        String s = engine.init(humans(0, 1, 2, 3), "CLASSIC", 3L, t0);
        s = engine.leave(s, 3, t0);
        assertThat(node(s).path("phase").asText()).isNotEqualTo("DONE");
        s = engine.leave(s, 2, t0);
        assertThat(node(s).path("phase").asText()).isNotEqualTo("DONE");   // two still playing
        s = engine.leave(s, 1, t0);
        ObjectNode a = node(s);
        assertThat(a.path("phase").asText()).isEqualTo("DONE");
        assertThat(ints(a.withArray("ranking"))).containsExactly(0, 1, 2, 3);
        assertThat(a.path("ranks").path("0").asInt()).isEqualTo(1);
        assertThat(a.path("ranks").path("3").asInt()).isEqualTo(4);
        assertThat(a.path("scores").path("0").asInt()).isEqualTo(10);
        assertThat(a.path("scores").path("1").asInt()).isEqualTo(6);
        assertThat(a.path("scores").path("2").asInt()).isEqualTo(3);
        assertThat(a.path("scores").path("3").asInt()).isEqualTo(1);
    }

    @Test
    void aFinishedPlayerRanksAboveTheLastActiveOne() {
        ObjectNode s = node(engine.init(humans(0, 1, 2), "CLASSIC", 3L, t0));
        s.withArray("finished").add(1);
        tokens(s, 1, LudoEngine.HOME, LudoEngine.HOME, LudoEngine.HOME, LudoEngine.HOME);
        ObjectNode a = node(engine.leave(Json.write(s), 2, t0));
        assertThat(a.path("phase").asText()).isEqualTo("DONE");
        assertThat(ints(a.withArray("ranking"))).containsExactly(1, 0, 2);
    }

    @Test
    void teamGame_endsWhenBothTeammatesAreHome_andTeammatesShareTheRank() {
        ObjectNode s = node(engine.init(humans(0, 1, 2, 3), "TEAM", 3L, t0));
        s.withArray("finished").add(0);
        String one = engine.leave(Json.write(s), 3, t0);
        assertThat(node(one).path("phase").asText()).isNotEqualTo("DONE");      // team 0 not complete, team 1 still has seat 1
        ObjectNode both = node(engine.init(humans(0, 1, 2, 3), "TEAM", 3L, t0));
        both.withArray("finished").add(0);
        both.withArray("finished").add(2);
        both.put("turnSeat", 1);
        ObjectNode a = node(engine.leave(Json.write(both), 3, t0));
        assertThat(a.path("phase").asText()).isEqualTo("DONE");
        assertThat(a.path("ranks").path("0").asInt()).isEqualTo(1);
        assertThat(a.path("ranks").path("2").asInt()).isEqualTo(1);
        assertThat(a.path("ranks").path("1").asInt()).isEqualTo(2);
        assertThat(a.path("ranks").path("3").asInt()).isEqualTo(2);
        assertThat(ints(a.withArray("ranking")).subList(0, 2)).containsExactlyInAnyOrder(0, 2);
    }

    @Test
    void teamGame_endsWhenAWholeTeamHasLeft() {
        String s = engine.init(humans(0, 1, 2, 3), "TEAM", 3L, t0);
        s = engine.leave(s, 1, t0);
        assertThat(node(s).path("phase").asText()).isNotEqualTo("DONE");
        s = engine.leave(s, 3, t0);
        ObjectNode a = node(s);
        assertThat(a.path("phase").asText()).isEqualTo("DONE");
        assertThat(a.path("ranks").path("0").asInt()).isEqualTo(1);
        assertThat(a.path("ranks").path("1").asInt()).isEqualTo(2);
    }

    // ------------------------------------------------------------------ robot move preference

    private ArrayNode legal(int... t) { ArrayNode a = Json.MAPPER.createArrayNode(); for (int i : t) a.add(i); return a; }

    @Test
    void robotPrefersHomeThenCaptureThenLeavingBaseThenTheFurthestToken() {
        ObjectNode s = node(engine.init(humans(0, 1), "CLASSIC", 3L, t0));
        tokens(s, 0, -1, 20, 54, 5);
        tokens(s, 1, 10, -1, -1, -1);                     // seat 1 relative 10 = absolute 23 (where token 1 lands with a 3)
        assertThat(LudoEngine.absolute(1, 10)).isEqualTo(23);
        assertThat(engine.bestToken(s, 0, 3, legal(0, 1, 2, 3))).isEqualTo(2);   // 54 + 3 = home
        assertThat(engine.bestToken(s, 0, 3, legal(0, 1, 3))).isEqualTo(1);      // capture
        assertThat(engine.bestToken(s, 0, 3, legal(3, 0))).isEqualTo(0);         // leave base
        assertThat(engine.bestToken(s, 0, 3, legal(3, 1))).isEqualTo(1);         // no capture there: furthest (20 > 5)
        tokens(s, 1, -1, -1, -1, -1);
        assertThat(engine.bestToken(s, 0, 3, legal(3, 1))).isEqualTo(1);         // furthest token, first wins ties only if equal
        assertThat(engine.bestToken(s, 0, 3, legal(1, 3))).isEqualTo(1);
    }

    @Test
    void robotDoesNotCountASafeSquareAsACapture() {
        ObjectNode s = node(engine.init(humans(0, 1), "CLASSIC", 3L, t0));
        tokens(s, 0, -1, 18, -1, -1);                     // 18 + 3 = 21, a safe square
        tokens(s, 1, 8, -1, -1, -1);                      // opponent on absolute 21
        assertThat(LudoEngine.isSafe(21)).isTrue();
        assertThat(LudoEngine.absolute(1, 8)).isEqualTo(21);
        assertThat(engine.bestToken(s, 0, 3, legal(1, 0))).isEqualTo(0);         // leaving base beats a "capture" that can't happen
    }
}
