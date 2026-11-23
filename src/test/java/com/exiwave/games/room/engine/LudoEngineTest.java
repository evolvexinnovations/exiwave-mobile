package com.exiwave.games.room.engine;

import com.exiwave.common.error.ApiException;
import com.exiwave.games.engine.Json;
import com.exiwave.games.room.engine.RoomEngine.Result;
import com.exiwave.games.room.engine.RoomEngine.Seat;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class LudoEngineTest {
    private final LudoEngine engine = new LudoEngine();
    private final Instant t0 = Instant.parse("2026-10-23T10:00:00Z");
    private static final long SEED = 42L;

    private static List<Seat> seats(int n) {
        return java.util.stream.IntStream.range(0, n).mapToObj(i -> new Seat(i, UUID.randomUUID(), null)).toList();
    }

    /** Index of the first roll (at or after {@code from}) that shows {@code value} for the seed. */
    static int rollIndexOf(long seed, int value, int from) {
        for (int i = from; i < 10_000; i++) if (LudoEngine.dice(seed, i) == value) return i;
        throw new AssertionError("no such roll");
    }

    /** Points the state's RNG at the next roll showing {@code value}. */
    static String nextRollIs(String state, int value) {
        ObjectNode s = Json.read(state);
        s.put("rolls", rollIndexOf(s.path("seed").asLong(), value, s.path("rolls").asInt()));
        return Json.write(s);
    }

    static String withToken(String state, int seat, int token, int pos) {
        ObjectNode s = Json.read(state);
        ((ArrayNode) s.get("tokens").get(String.valueOf(seat))).set(token, pos);
        return Json.write(s);
    }

    static String withTurn(String state, int seat, String phase, Integer dice, int... legal) {
        ObjectNode s = Json.read(state);
        s.put("turnSeat", seat); s.put("phase", phase);
        if (dice == null) s.putNull("dice"); else s.put("dice", dice);
        ArrayNode l = s.putArray("legalTokens");
        for (int t : legal) l.add(t);
        return Json.write(s);
    }

    static ObjectNode node(String state) { return Json.read(state); }
    static int pos(String state, int seat, int token) { return node(state).get("tokens").get(String.valueOf(seat)).get(token).asInt(); }
    static List<String> logTypes(String state) { return node(state).withArray("log").findValuesAsText("t"); }

    @Test
    void diceAreReproducibleForASeedAndAlwaysOneToSix() {
        for (int i = 0; i < 500; i++) {
            assertThat(LudoEngine.dice(SEED, i)).isBetween(1, 6).isEqualTo(LudoEngine.dice(SEED, i));
        }
        assertThat(LudoEngine.dice(1L, 0)).isNotEqualTo(LudoEngine.dice(2L, 0) + 100); // different seeds are allowed to differ
    }

    @Test
    void initPutsEveryTokenInBaseAndSeatZeroRollsFirst() {
        String s = engine.init(seats(3), "CLASSIC", SEED, t0);
        ObjectNode n = node(s);
        assertThat(n.get("phase").asText()).isEqualTo("ROLL");
        assertThat(n.get("turnSeat").asInt()).isZero();
        assertThat(n.get("tokens").get("0")).hasSize(4).allMatch(t -> t.asInt() == -1);
        assertThat(n.get("turnEndsAt").asLong()).isEqualTo(t0.plusSeconds(30).toEpochMilli());
        assertThat(engine.canAct(s, 0)).isTrue();
        assertThat(engine.canAct(s, 1)).isFalse();
        assertThat(engine.result(s)).isEmpty();
        assertThatThrownBy(() -> engine.init(seats(1), "CLASSIC", SEED, t0)).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> engine.init(seats(3), "TEAM", SEED, t0)).hasMessageContaining("exactly 4");
    }

    @Test
    void leavingBaseNeedsASixInClassic() {
        String s = nextRollIs(engine.init(seats(2), "CLASSIC", SEED, t0), 3);
        String after = engine.apply(s, 0, "{\"roll\":true}", t0);
        // nothing can move on a 3 with everything in base: the turn passes, the roll stays visible
        assertThat(node(after).get("lastRoll").asInt()).isEqualTo(3);
        assertThat(node(after).get("turnSeat").asInt()).isEqualTo(1);
        assertThat(node(after).get("phase").asText()).isEqualTo("ROLL");
        assertThat(logTypes(after)).contains("noMove");

        String six = nextRollIs(engine.init(seats(2), "CLASSIC", SEED, t0), 6);
        String rolled = engine.apply(six, 0, "{\"roll\":true}", t0);
        assertThat(node(rolled).get("phase").asText()).isEqualTo("MOVE");
        assertThat(node(rolled).get("dice").asInt()).isEqualTo(6);
        assertThat(node(rolled).withArray("legalTokens")).extracting(JsonNode::asInt).containsExactly(0, 1, 2, 3);
        assertThatThrownBy(() -> engine.apply(rolled, 0, "{\"roll\":true}", t0)).hasMessageContaining("Move a token");
        assertThatThrownBy(() -> engine.apply(rolled, 1, "{\"token\":0}", t0)).hasMessageContaining("Not your turn");
        String moved = engine.apply(rolled, 0, "{\"token\":2}", t0);
        assertThat(pos(moved, 0, 2)).isZero();
        // a six earns another roll
        assertThat(node(moved).get("turnSeat").asInt()).isZero();
        assertThat(node(moved).get("phase").asText()).isEqualTo("ROLL");
        assertThat(node(moved).get("sixes").asInt()).isEqualTo(1);
    }

    @Test
    void quickModeHasTwoTokensThatLeaveBaseOnAnyRoll() {
        String s = nextRollIs(engine.init(seats(2), "QUICK", SEED, t0), 2);
        assertThat(node(s).get("tokens").get("0")).hasSize(2);
        String rolled = engine.apply(s, 0, "{\"roll\":true}", t0);
        assertThat(node(rolled).get("phase").asText()).isEqualTo("MOVE");
        assertThat(node(rolled).withArray("legalTokens")).extracting(JsonNode::asInt).containsExactly(0, 1);
    }

    @Test
    void landingOnAnOpponentCapturesAndGrantsAnExtraTurn() {
        String s = engine.init(seats(2), "CLASSIC", SEED, t0);
        s = withToken(s, 0, 0, 2);                       // seat 0 on absolute 2
        s = withToken(s, 1, 0, (5 - 13 + 52) % 52);      // seat 1 standing on absolute 5
        s = withTurn(s, 0, "MOVE", 3, 0);
        String after = engine.apply(s, 0, "{\"token\":0}", t0);
        assertThat(pos(after, 0, 0)).isEqualTo(5);
        assertThat(pos(after, 1, 0)).isEqualTo(-1);
        assertThat(logTypes(after)).contains("capture");
        assertThat(node(after).get("turnSeat").asInt()).isZero();
        assertThat(node(after).get("phase").asText()).isEqualTo("ROLL");
    }

    @Test
    void noCaptureOnSafeSquares() {
        assertThat(LudoEngine.isSafe(8)).isTrue();
        assertThat(LudoEngine.isSafe(13)).isTrue();
        assertThat(LudoEngine.isSafe(5)).isFalse();
        String s = engine.init(seats(2), "CLASSIC", SEED, t0);
        s = withToken(s, 0, 0, 5);                       // moving to absolute 8 (star)
        s = withToken(s, 1, 0, (8 - 13 + 52) % 52);
        s = withTurn(s, 0, "MOVE", 3, 0);
        String after = engine.apply(s, 0, "{\"token\":0}", t0);
        assertThat(pos(after, 0, 0)).isEqualTo(8);
        assertThat(pos(after, 1, 0)).isEqualTo(47);
        assertThat(logTypes(after)).doesNotContain("capture");
        assertThat(node(after).get("turnSeat").asInt()).isEqualTo(1);   // plain move: turn passes
    }

    @Test
    void threeConsecutiveSixesForfeitTheTurn() {
        String s = engine.init(seats(2), "CLASSIC", SEED, t0);
        ObjectNode n = node(s);
        n.put("sixes", 2);
        s = nextRollIs(Json.write(n), 6);
        String after = engine.apply(s, 0, "{\"roll\":true}", t0);
        assertThat(logTypes(after)).contains("threeSixes");
        assertThat(node(after).get("turnSeat").asInt()).isEqualTo(1);
        assertThat(node(after).get("sixes").asInt()).isZero();
        assertThat(node(after).get("phase").asText()).isEqualTo("ROLL");
    }

    @Test
    void homeMustBeHitExactly() {
        String s = withToken(engine.init(seats(2), "CLASSIC", SEED, t0), 0, 0, 55);
        String tooBig = engine.apply(nextRollIs(s, 3), 0, "{\"roll\":true}", t0);
        assertThat(logTypes(tooBig)).contains("noMove");                 // 55 + 3 overshoots 57; the rest sit in base
        assertThat(node(tooBig).get("turnSeat").asInt()).isEqualTo(1);

        String exact = engine.apply(nextRollIs(s, 2), 0, "{\"roll\":true}", t0);
        assertThat(node(exact).withArray("legalTokens")).extracting(JsonNode::asInt).containsExactly(0);
        String home = engine.apply(exact, 0, "{\"token\":0}", t0);
        assertThat(pos(home, 0, 0)).isEqualTo(LudoEngine.HOME);
        assertThat(logTypes(home)).contains("home");
        assertThat(node(home).get("turnSeat").asInt()).isZero();         // bringing a token home earns another roll
        assertThatThrownBy(() -> engine.apply(exact, 0, "{\"token\":1}", t0)).hasMessageContaining("can't move");
        assertThatThrownBy(() -> engine.apply(exact, 0, "{\"token\":9}", t0)).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> engine.apply(exact, 0, "{}", t0)).hasMessageContaining("roll");
    }

    @Test
    void tickDoesNothingBeforeTheDeadlineAndAutoPlaysAfterIt() {
        String s = engine.init(seats(2), "CLASSIC", SEED, t0);
        assertThat(engine.tick(s, t0.plusSeconds(29))).isSameAs(s);
        String after = engine.tick(s, t0.plusSeconds(31));
        assertThat(after).isNotEqualTo(s);
        assertThat(logTypes(after)).contains("away", "robot", "roll");   // a human timing out is away; the robot plays (23 Nov)
        assertThat(node(after).get("rolls").asInt()).isGreaterThan(0);
        // the idle player's whole turn chain is played: the turn now belongs to seat 1 (or the game went on)
        assertThat(node(after).get("turnSeat").asInt()).isEqualTo(1);
        assertThat(node(after).get("turnEndsAt").asLong()).isEqualTo(t0.plusSeconds(31 + 30).toEpochMilli());
    }

    @Test
    void timeoutAutoMovePrefersHomeInOverCaptureOverLeavingBaseOverFurthest() {
        String s = engine.init(seats(2), "CLASSIC", SEED, t0);
        s = withToken(s, 0, 0, 55);                      // home-in with a 2
        s = withToken(s, 0, 1, 20);
        s = withToken(s, 1, 0, 22 - 13);                 // capturable at absolute 22 by token 1
        s = withTurn(s, 0, "MOVE", 2, 0, 1);
        ObjectNode n = node(s); n.put("turnEndsAt", t0.toEpochMilli()); s = Json.write(n);
        String after = engine.tick(s, t0.plusSeconds(1));
        assertThat(pos(after, 0, 0)).isEqualTo(LudoEngine.HOME);
        assertThat(logTypes(after)).contains("home");                    // home-in chosen first (the extra turn is auto-played too)
        assertThat(pos(after, 0, 1)).isGreaterThanOrEqualTo(20);

        String s2 = withTurn(withToken(withToken(engine.init(seats(2), "CLASSIC", SEED, t0), 0, 1, 20), 1, 0, 22 - 13), 0, "MOVE", 2, 1, 2);
        s2 = withToken(s2, 0, 2, 30);
        n = node(s2); n.put("turnEndsAt", t0.toEpochMilli()); s2 = Json.write(n);
        String captured = engine.tick(s2, t0.plusSeconds(1));
        assertThat(pos(captured, 0, 1)).isEqualTo(22);
        assertThat(pos(captured, 1, 0)).isEqualTo(-1);

        ObjectNode base = node(withTurn(withToken(withToken(engine.init(seats(2), "CLASSIC", SEED, t0), 0, 1, 10), 0, 2, 30), 0, "MOVE", 6, 0, 1, 2));
        assertThat(engine.bestToken(base, 0, 6, base.withArray("legalTokens"))).isEqualTo(0);      // leave base beats advancing
        ObjectNode far = node(withTurn(withToken(withToken(engine.init(seats(2), "CLASSIC", SEED, t0), 0, 1, 10), 0, 2, 30), 0, "MOVE", 2, 1, 2));
        assertThat(engine.bestToken(far, 0, 2, far.withArray("legalTokens"))).isEqualTo(2);        // furthest token otherwise
    }

    @Test
    void matchEndsWhenAllButOneAreHomeAndRanksByFinishingOrder() {
        String s = engine.init(seats(3), "CLASSIC", SEED, t0);
        for (int t = 0; t < 4; t++) s = withToken(s, 1, t, LudoEngine.HOME);
        ObjectNode n = node(s); n.putArray("finished").add(1); s = Json.write(n);          // seat 1 already finished
        for (int t = 0; t < 3; t++) s = withToken(s, 0, t, LudoEngine.HOME);
        s = withToken(s, 0, 3, 56);
        s = withToken(s, 2, 0, 20);
        s = withTurn(s, 0, "MOVE", 1, 3);
        String done = engine.apply(s, 0, "{\"token\":3}", t0);
        assertThat(node(done).get("phase").asText()).isEqualTo("DONE");
        Result r = engine.result(done).orElseThrow();
        assertThat(r.ranking()).containsExactly(1, 0, 2);
        assertThat(r.ranks()).containsEntry(1, 1).containsEntry(0, 2).containsEntry(2, 3);
        assertThat(r.scores()).containsEntry(1, 10).containsEntry(0, 6).containsEntry(2, 3);
        assertThat(r.winnerSeat()).isEqualTo(1);
        assertThat(engine.canAct(done, 2)).isFalse();
        assertThatThrownBy(() -> engine.apply(done, 2, "{\"roll\":true}", t0)).hasMessageContaining("over");
        assertThat(engine.tick(done, t0.plusSeconds(100))).isSameAs(done);
    }

    @Test
    void playersWhoLeaveAreSkippedAndTheLastOneStandingWins() {
        String s = engine.init(seats(3), "CLASSIC", SEED, t0);
        String oneLeft = engine.leave(s, 1, t0);
        assertThat(node(oneLeft).withArray("left")).extracting(JsonNode::asInt).containsExactly(1);
        assertThat(engine.result(oneLeft)).isEmpty();
        // seat 0 finishes its turn with a non-six: the turn skips seat 1
        String rolled = engine.apply(nextRollIs(oneLeft, 4), 0, "{\"roll\":true}", t0);
        assertThat(node(rolled).get("turnSeat").asInt()).isEqualTo(2);
        assertThatThrownBy(() -> engine.apply(withTurn(rolled, 1, "ROLL", null), 1, "{\"roll\":true}", t0)).hasMessageContaining("left");
        String twoLeft = engine.leave(rolled, 2, t0);
        Result r = engine.result(twoLeft).orElseThrow();
        assertThat(r.ranking()).containsExactly(0, 2, 1);                // last to leave ranks above the first leaver
        assertThat(r.ranks()).containsEntry(0, 1);
        assertThat(engine.leave(twoLeft, 0, t0)).isSameAs(twoLeft);
    }

    @Test
    void teamModePairsOppositeSeatsAndWinsTogether() {
        String s = engine.init(seats(4), "TEAM", SEED, t0);
        ObjectNode n = node(s);
        assertThat(n.get("teams").get("0").asInt()).isZero();
        assertThat(n.get("teams").get("2").asInt()).isZero();
        assertThat(n.get("teams").get("1").asInt()).isEqualTo(1);
        // team-mates can't capture each other
        s = withToken(s, 0, 0, 2);
        s = withToken(s, 2, 0, (5 - 26 + 52) % 52);
        s = withTurn(s, 0, "MOVE", 3, 0);
        String moved = engine.apply(s, 0, "{\"token\":0}", t0);
        assertThat(pos(moved, 2, 0)).isEqualTo((5 - 26 + 52) % 52);
        // seat 2 already home, seat 0 brings its last token home -> team 0 wins, both rank 1
        for (int t = 0; t < 4; t++) moved = withToken(moved, 2, t, LudoEngine.HOME);
        n = node(moved); n.putArray("finished").add(2); moved = Json.write(n);
        for (int t = 0; t < 3; t++) moved = withToken(moved, 0, t, LudoEngine.HOME);
        moved = withToken(moved, 0, 3, 56);
        moved = withTurn(moved, 0, "MOVE", 1, 3);
        String done = engine.apply(moved, 0, "{\"token\":3}", t0);
        Result r = engine.result(done).orElseThrow();
        assertThat(r.ranking().subList(0, 2)).containsExactlyInAnyOrder(0, 2);
        assertThat(r.ranks()).containsEntry(0, 1).containsEntry(2, 1).containsEntry(1, 2).containsEntry(3, 2);
        assertThat(r.scores()).containsEntry(1, 6).containsEntry(3, 6);
    }

    @Test
    void viewHidesTheSeedAndLogIsBounded() {
        String s = engine.init(seats(2), "CLASSIC", SEED, t0);
        for (int i = 0; i < 20; i++) s = engine.tick(s, t0.plus(Duration.ofSeconds(31L * (i + 1))));
        ObjectNode v = (ObjectNode) engine.view(s, 1);
        assertThat(v.has("seed")).isFalse();
        assertThat(v.has("rolls")).isFalse();
        assertThat(v.get("mySeat").asInt()).isEqualTo(1);
        assertThat(v.withArray("log").size()).isLessThanOrEqualTo(LudoEngine.LOG_SIZE);
        assertThat(v.get("tokens").get("1")).hasSize(4);
        // seat 0 idled through five robot turns and was eliminated (tokens taken off the board)
        assertThat(v.get("eliminated").toString()).isEqualTo("[0]");
        assertThat(v.get("tokens").get("0").size()).isZero();
    }
}
