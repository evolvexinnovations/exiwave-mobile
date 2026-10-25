package com.exiwave.games.room.engine;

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
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class BlitzEngineTest {
    private final BlitzEngine engine = new BlitzEngine();
    private final Instant t0 = Instant.parse("2026-10-23T10:00:00Z");

    private static List<Seat> seats(int n) { return IntStream.range(0, n).mapToObj(i -> new Seat(i, UUID.randomUUID(), null)).toList(); }
    static ObjectNode node(String s) { return Json.read(s); }
    static JsonNode puzzle(String s) { ObjectNode n = node(s); return n.get("puzzles").get(n.get("round").asInt() - 1); }
    static Instant opens(String s) { return Instant.ofEpochMilli(node(s).get("roundOpensAt").asLong()); }
    static Instant ends(String s) { return Instant.ofEpochMilli(node(s).get("roundEndsAt").asLong()); }

    /** The server-side correct answer for the open round (tests may peek; clients never can). */
    static String correct(String s) {
        JsonNode p = puzzle(s);
        return switch (p.get("sub").asText()) {
            case "LIGHTNING_TAP" -> "\"tap\"";
            case "MEMORY_RUSH" -> "\"" + p.get("answer").asText() + "\"";
            default -> p.get("answer").asText();
        };
    }

    /** A moment when a correct answer is accepted (after the green light for Lightning Tap). */
    static Instant answerTime(String s) {
        JsonNode p = puzzle(s);
        long delay = p.get("sub").asText().equals("LIGHTNING_TAP") ? p.get("greenDelayMs").asLong() : 0;
        return opens(s).plusMillis(delay + 1000);
    }

    /** For Lightning Tap only an early tap is wrong; any other game takes a wrong option at the normal time. */
    static Instant wrongTime(String s) {
        return puzzle(s).get("sub").asText().equals("LIGHTNING_TAP") ? opens(s).plusMillis(100) : answerTime(s);
    }

    static String answer(int round, String answer, long ms) { return "{\"round\":" + round + ",\"answer\":" + answer + ",\"ms\":" + ms + "}"; }

    @Test
    void initSchedulesFiveRoundsWithEveryMiniGameAndADoubledFinal() {
        String s = engine.init(seats(3), "CLASSIC", 7L, t0);
        ObjectNode n = node(s);
        assertThat(n.get("phase").asText()).isEqualTo("COUNTDOWN");
        assertThat(n.get("round").asInt()).isEqualTo(1);
        assertThat(n.get("roundOpensAt").asLong()).isEqualTo(t0.toEpochMilli() + BlitzEngine.COUNTDOWN_MS);
        assertThat(n.get("roundEndsAt").asLong()).isEqualTo(t0.toEpochMilli() + BlitzEngine.COUNTDOWN_MS + BlitzEngine.ROUND_MS);
        assertThat(n.get("puzzles")).hasSize(5);
        assertThat(n.get("puzzles").findValuesAsText("sub").subList(0, 4)).containsExactlyInAnyOrder(BlitzEngine.KINDS);
        assertThat(n.get("puzzles").get(4).get("kind").asText()).isEqualTo("FINAL_SHOWDOWN");
        assertThat(n.get("puzzles").get(4).get("multiplier").asInt()).isEqualTo(2);
        assertThat(engine.init(seats(3), "CLASSIC", 7L, t0)).isEqualTo(s);     // deterministic for a seed
        assertThatThrownBy(() -> engine.init(seats(7), "CLASSIC", 7L, t0)).isInstanceOf(ApiException.class);
    }

    @Test
    void roundsOpenAndCloseOnServerTime() {
        String s = engine.init(seats(2), "CLASSIC", 7L, t0);
        assertThat(engine.canAct(s, 0)).isFalse();
        assertThatThrownBy(() -> engine.apply(s, 0, answer(1, correct(s), 100), t0.plusSeconds(1))).hasMessageContaining("isn't open");
        assertThat(engine.tick(s, t0.plusSeconds(2))).isSameAs(s);
        String play = engine.tick(s, opens(s));
        assertThat(node(play).get("phase").asText()).isEqualTo("PLAY");
        assertThat(engine.canAct(play, 0)).isTrue();
        assertThatThrownBy(() -> engine.apply(play, 0, answer(2, "0", 100), opens(s).plusSeconds(1))).hasMessageContaining("Round 2");
        String closed = engine.tick(play, ends(play));
        ObjectNode c = node(closed);
        assertThat(c.get("phase").asText()).isEqualTo("INTERMISSION");
        assertThat(c.get("round").asInt()).isEqualTo(2);
        assertThat(c.get("roundOpensAt").asLong()).isEqualTo(ends(play).toEpochMilli() + BlitzEngine.INTERMISSION_MS);
        assertThat(c.get("roundResults")).hasSize(1);
        assertThat(c.get("roundResults").get(0).get("results")).allMatch(r -> !r.get("answered").asBoolean() && r.get("points").asInt() == 0);
        // let the clock run out: five rounds then DONE with a ranking
        String st = closed;
        Instant now = ends(play);
        while (!node(st).get("phase").asText().equals("DONE")) { now = now.plusSeconds(1); st = engine.tick(st, now); }
        assertThat(node(st).get("roundResults")).hasSize(5);
        assertThat(engine.result(st)).isPresent();
        assertThat(engine.tick(st, now.plusSeconds(60))).isSameAs(st);
        // total: countdown + 5 rounds + 4 intermissions
        long expectedEnd = t0.toEpochMilli() + BlitzEngine.COUNTDOWN_MS + 5L * BlitzEngine.ROUND_MS + 4L * BlitzEngine.INTERMISSION_MS;
        assertThat(now.toEpochMilli()).isBetween(expectedEnd, expectedEnd + 1000);
    }

    @Test
    void firstAnswerCountsAndDuplicatesAreIgnored() {
        String s = engine.tick(engine.init(seats(2), "CLASSIC", 7L, t0), opens(engine.init(seats(2), "CLASSIC", 7L, t0)));
        Instant at = answerTime(s);
        String once = engine.apply(s, 0, answer(1, correct(s), 500), at);
        assertThat(engine.canAct(once, 0)).isFalse();
        assertThat(engine.canAct(once, 1)).isTrue();
        String twice = engine.apply(once, 0, answer(1, "\"garbage\"", 1), at.plusMillis(10));
        assertThat(twice).isEqualTo(once);
        ObjectNode mine = (ObjectNode) node(twice).get("answers").get("0");
        assertThat(mine.get("correct").asBoolean()).isTrue();
    }

    @Test
    void reactionTimeIsClampedToWhatTheServerSaw() {
        String init = engine.init(seats(2), "CLASSIC", 7L, t0);
        String s = engine.tick(init, opens(init));
        Instant at = answerTime(s);                                   // ~1s after the puzzle (or the green light) appeared
        JsonNode p = puzzle(s);
        long reference = opens(s).toEpochMilli() + (p.get("sub").asText().equals("LIGHTNING_TAP") ? p.get("greenDelayMs").asLong() : 0);
        String a = engine.apply(s, 0, answer(1, correct(s), 5), at);
        long stored = node(a).get("answers").get("0").get("ms").asLong();
        assertThat(stored).isEqualTo(at.toEpochMilli() - reference - BlitzEngine.LATENCY_ALLOWANCE_MS);
        // an honest slower client value is kept
        String b = engine.apply(s, 1, answer(1, correct(s), 4_000), at);
        assertThat(node(b).get("answers").get("1").get("ms").asLong()).isEqualTo(4_000);
    }

    @Test
    void lightningTapBeforeGreenScoresNothing() {
        // find a seed whose first round is LIGHTNING_TAP
        String init = null;
        for (long seed = 1; seed < 500 && init == null; seed++) {
            String c = engine.init(seats(2), "CLASSIC", seed, t0);
            if (puzzle(c).get("sub").asText().equals("LIGHTNING_TAP")) init = c;
        }
        assertThat(init).isNotNull();
        String s = engine.tick(init, opens(init));
        ObjectNode early = (ObjectNode) engine.view(s, 0);
        assertThat(early.get("puzzle").get("green").asBoolean()).isFalse();
        assertThat(early.get("puzzle").has("greenAt")).isFalse();
        String tooEarly = engine.apply(s, 0, answer(1, "\"tap\"", 10), opens(s).plusMillis(100));
        assertThat(node(tooEarly).get("answers").get("0").get("correct").asBoolean()).isFalse();
        long green = opens(s).toEpochMilli() + puzzle(s).get("greenDelayMs").asLong();
        String lit = engine.tick(s, Instant.ofEpochMilli(green));
        ObjectNode v = (ObjectNode) engine.view(lit, 1);
        assertThat(v.get("puzzle").get("green").asBoolean()).isTrue();
        assertThat(v.get("puzzle").get("greenAt").asLong()).isEqualTo(green);
        String onTime = engine.apply(lit, 1, answer(1, "\"tap\"", 200), Instant.ofEpochMilli(green + 400));
        assertThat(node(onTime).get("answers").get("1").get("correct").asBoolean()).isTrue();
    }

    @Test
    void pointsGoByRankAmongCorrectAnswersAndTheFinalCountsDouble() {
        String init = engine.init(seats(3), "CLASSIC", 7L, t0);
        String s = init;
        int[] totals = new int[3];
        for (int round = 1; round <= 5; round++) {
            s = engine.tick(s, opens(s));
            Instant at = answerTime(s);
            int mult = puzzle(s).get("multiplier").asInt();
            s = engine.apply(s, 2, answer(round, "\"wrong\"", 100), wrongTime(s));         // wrong (or too early): 0 points
            s = engine.apply(s, 1, answer(round, correct(s), 300), at);                  // fastest correct
            s = engine.apply(s, 0, answer(round, correct(s), 900), at.plusMillis(600));    // second; closes the round
            JsonNode rr = node(s).get("roundResults").get(round - 1);
            assertThat(rr.get("results").get(1).get("points").asInt()).isEqualTo(5 * mult);
            assertThat(rr.get("results").get(0).get("points").asInt()).isEqualTo(3 * mult);
            assertThat(rr.get("results").get(2).get("points").asInt()).isZero();
            totals[0] += 3 * mult; totals[1] += 5 * mult; totals[2] += 0;
        }
        assertThat(node(s).get("phase").asText()).isEqualTo("DONE");
        Result r = engine.result(s).orElseThrow();
        assertThat(r.ranking()).containsExactly(1, 0, 2);
        assertThat(r.scores()).containsEntry(0, totals[0]).containsEntry(1, totals[1]).containsEntry(2, 0);
        assertThat(totals[1]).isEqualTo(5 * 4 + 10);
    }

    @Test
    void tieBreaksByCorrectCountThenAverageSpeed() {
        String s = engine.init(seats(2), "CLASSIC", 11L, t0);
        for (int round = 1; round <= 5; round++) {
            s = engine.tick(s, opens(s));
            Instant at = answerTime(s);
            // alternate who is first so both end on equal points; seat 1 answers wrong once in round 3 but earns back in round 5? keep points equal:
            if (round == 1 || round == 2) { s = engine.apply(s, 0, answer(round, correct(s), 300), at); s = engine.apply(s, 1, answer(round, correct(s), 400), at.plusMillis(100)); }
            else if (round == 3 || round == 4) { s = engine.apply(s, 1, answer(round, correct(s), 300), at); s = engine.apply(s, 0, answer(round, correct(s), 400), at.plusMillis(100)); }
            else { s = engine.apply(s, 0, answer(round, correct(s), 2_000), at.plusMillis(1_700)); s = engine.apply(s, 1, answer(round, correct(s), 2_100), at.plusMillis(1_800)); }
        }
        ObjectNode n = node(s);
        // points: seat0 5+5+3+3+10 = 26, seat1 3+3+5+5+6 = 22 -> seat 0 wins on points
        assertThat(n.get("scores").get("0").asInt()).isEqualTo(26);
        assertThat(n.get("scores").get("1").asInt()).isEqualTo(22);
        assertThat(engine.result(s).orElseThrow().ranking()).containsExactly(0, 1);

        // equal points and correct count: the faster average reaction wins
        String t = engine.init(seats(2), "CLASSIC", 11L, t0);
        for (int round = 1; round <= 5; round++) {
            t = engine.tick(t, opens(t));
            Instant at = answerTime(t);
            if (round == 5) { t = engine.apply(t, 0, answer(round, "\"wrong\"", 300), wrongTime(t)); t = engine.apply(t, 1, answer(round, "\"wrong\"", 300), wrongTime(t)); }
            else if (round % 2 == 1) { t = engine.apply(t, 0, answer(round, correct(t), 100), at); t = engine.apply(t, 1, answer(round, correct(t), 1_600), at.plusMillis(800)); }
            else { t = engine.apply(t, 1, answer(round, correct(t), 100), at); t = engine.apply(t, 0, answer(round, correct(t), 900), at.plusMillis(800)); }
        }
        ObjectNode m = node(t);
        assertThat(m.get("scores").get("0").asInt()).isEqualTo(m.get("scores").get("1").asInt());
        assertThat(m.get("correct").get("0").asInt()).isEqualTo(m.get("correct").get("1").asInt());
        assertThat(m.get("totalMs").get("0").asLong()).isLessThan(m.get("totalMs").get("1").asLong());
        assertThat(engine.result(t).orElseThrow().ranking()).containsExactly(0, 1);

        // equal points: more correct answers beat a faster average
        String u = engine.init(seats(2), "CLASSIC", 11L, t0);
        ObjectNode un = node(u);
        un.put("round", 5); un.put("phase", "PLAY");
        un.withObject("scores").put("0", 10).put("1", 10);
        un.withObject("correct").put("0", 2).put("1", 3);
        un.withObject("totalMs").put("0", 1_000).put("1", 9_000);
        String last = engine.tick(Json.write(un), opens(u));
        last = engine.apply(last, 0, answer(5, "\"wrong\"", 1), wrongTime(last));
        last = engine.apply(last, 1, answer(5, "\"wrong\"", 1), wrongTime(last));
        assertThat(engine.result(last).orElseThrow().ranking()).containsExactly(1, 0);
    }

    @Test
    void viewNeverLeaksAnswersAndHidesTheMemorySequenceAfterThreeSeconds() {
        for (long seed = 1; seed <= 12; seed++) {
            String init = engine.init(seats(2), "CLASSIC", seed, t0);
            String s = engine.tick(init, opens(init));
            String view = Json.write((JsonNode) engine.view(s, 0));
            assertThat(view).doesNotContain("\"answer\"").doesNotContain("greenDelayMs").doesNotContain("\"seed\"").doesNotContain("puzzles");
            ObjectNode v = node(view);
            assertThat(v.get("phase").asText()).isEqualTo("PLAY");
            assertThat(v.get("myAnswer").isNull()).isTrue();
            if (puzzle(s).get("sub").asText().equals("MEMORY_RUSH")) {
                assertThat(v.get("puzzle").get("sequence")).hasSize(5);
                String hidden = engine.tick(s, opens(s).plusMillis(BlitzEngine.MEMORY_SHOW_MS));
                assertThat(((ObjectNode) engine.view(hidden, 0)).get("puzzle").has("sequence")).isFalse();
                // an answer given as an array is accepted
                String arr = Json.write(puzzle(s).get("sequence"));
                String a = engine.apply(hidden, 0, "{\"round\":1,\"answer\":" + arr + ",\"ms\":500}", opens(s).plusSeconds(4));
                assertThat(node(a).get("answers").get("0").get("correct").asBoolean()).isTrue();
            }
            // the other player's answer is not visible, only mine
            String a = engine.apply(s, 1, answer(1, correct(s), 400), answerTime(s));
            ObjectNode mineView = (ObjectNode) engine.view(a, 0);
            assertThat(mineView.get("myAnswer").isNull()).isTrue();
            assertThat(Json.write(mineView)).doesNotContain("\"answers\"");
        }
    }

    @Test
    void leavingWithOneOpponentEndsTheMatchWithTheLeaverLast() {
        String init = engine.init(seats(2), "CLASSIC", 7L, t0);
        String s = engine.tick(init, opens(init));
        s = engine.apply(s, 1, answer(1, correct(s), 200), answerTime(s));
        String left = engine.leave(s, 1, answerTime(s));
        assertThat(node(left).get("phase").asText()).isEqualTo("DONE");
        Result r = engine.result(left).orElseThrow();
        assertThat(r.ranking()).containsExactly(0, 1);
        Instant later = answerTime(s);
        assertThatThrownBy(() -> engine.apply(left, 0, answer(1, "0", 1), later)).hasMessageContaining("over");

        // with three players one leaving just closes the round early once the others answered
        String three = engine.init(seats(3), "CLASSIC", 7L, t0);
        three = engine.tick(three, opens(three));
        three = engine.apply(three, 0, answer(1, correct(three), 200), answerTime(three));
        three = engine.apply(three, 1, answer(1, correct(three), 300), answerTime(three));
        String gone = engine.leave(three, 2, answerTime(three));
        assertThat(node(gone).get("phase").asText()).isEqualTo("INTERMISSION");
        assertThat(node(gone).get("round").asInt()).isEqualTo(2);
        Instant later3 = answerTime(three);
        assertThatThrownBy(() -> engine.apply(gone, 2, answer(2, "0", 1), later3)).hasMessageContaining("left");
    }
}
