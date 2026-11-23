package com.exiwave.games.room.engine;

import com.exiwave.common.security.BotUsers;
import com.exiwave.games.engine.Json;
import com.exiwave.games.room.engine.RoomEngine.Seat;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** Tester round 23 Nov: Away status, five robot turns, elimination, "I'm back", bot-only tables end. */
class LudoAwayTest {
    private final LudoEngine engine = new LudoEngine();
    private final Instant t0 = Instant.parse("2026-11-23T10:00:00Z");

    private static List<Seat> humans(int... seats) {
        return java.util.Arrays.stream(seats).mapToObj(i -> new Seat(i, UUID.randomUUID(), null)).toList();
    }

    private static ObjectNode node(String s) { return Json.read(s); }
    private static boolean has(JsonNode arr, int v) { for (JsonNode n : arr) if (n.asInt() == v) return true; return false; }

    /** Ticks at each turn deadline until {@code seat} is to move again (its turn chain is played by the timer). */
    private String timeOutUntilTurnOf(String s, int seat) {
        for (int i = 0; i < 50; i++) {
            ObjectNode n = node(s);
            if (n.path("phase").asText().equals("DONE")) return s;
            if (n.path("turnSeat").asInt() == seat && i > 0) return s;
            s = engine.tick(s, Instant.ofEpochMilli(n.path("turnEndsAt").asLong()));
        }
        return s;
    }

    @Test
    void aTimeoutMarksTheHumanAwayAndTheRobotPlaysQuicklyFromThenOn() {
        String s = engine.init(humans(0, 2, 3), "CLASSIC", 7L, t0);
        ObjectNode n = node(s);
        assertThat(n.get("bots").size()).isZero();
        String after = engine.tick(s, t0.plusSeconds(30));
        ObjectNode a = node(after);
        assertThat(has(a.withArray("away"), 0)).isTrue();
        assertThat(a.path("robotTurns").path("0").asInt()).isEqualTo(1);
        assertThat(a.withArray("log").findValuesAsText("t")).contains("away", "robot");
        // the next player (not away) keeps the full 30 s; seat 0's next turn will be the short robot turn
        assertThat(a.path("turnSeat").asInt()).isEqualTo(2);
        assertThat(a.path("turnEndsAt").asLong()).isEqualTo(t0.plusSeconds(60).toEpochMilli());
        // play the others' turns themselves (dice only) until seat 0 is up again: its turn is the short robot turn
        String cur = after;
        Instant now = t0.plusSeconds(30);
        for (int i = 0; i < 30 && node(cur).path("turnSeat").asInt() != 0; i++) {
            ObjectNode c = node(cur);
            int seat = c.path("turnSeat").asInt();
            now = now.plusSeconds(1);
            cur = c.path("phase").asText().equals("ROLL") ? engine.apply(cur, seat, "{\"roll\":true}", now)
                    : engine.apply(cur, seat, "{\"token\":" + c.withArray("legalTokens").get(0).asInt() + "}", now);
        }
        ObjectNode b = node(cur);
        assertThat(b.path("turnSeat").asInt()).isZero();
        assertThat(b.path("turnEndsAt").asLong()).isEqualTo(now.plusSeconds(LudoEngine.AWAY_TURN_SECONDS).toEpochMilli());
    }

    @Test
    void fiveRobotTurnsEliminateThePlayerAndTheOthersCarryOn() {
        String s = engine.init(humans(0, 1, 2), "CLASSIC", 11L, t0);
        int guard = 0;
        while (!has(node(s).withArray("eliminated"), 0) && guard++ < 200) {
            ObjectNode n = node(s);
            if (n.path("turnSeat").asInt() == 0) s = engine.tick(s, Instant.ofEpochMilli(n.path("turnEndsAt").asLong()));
            else {
                // seats 1 and 2 are active players: they roll (and move the first legal token) themselves
                int seat = n.path("turnSeat").asInt();
                s = engine.apply(s, seat, "{\"roll\":true}", t0);
                ObjectNode m = node(s);
                if (m.path("phase").asText().equals("MOVE") && m.path("turnSeat").asInt() == seat)
                    s = engine.apply(s, seat, "{\"token\":" + m.withArray("legalTokens").get(0).asInt() + "}", t0);
            }
        }
        ObjectNode n = node(s);
        assertThat(has(n.withArray("eliminated"), 0)).isTrue();
        assertThat(n.path("robotTurns").path("0").asInt()).isEqualTo(LudoEngine.MAX_ROBOT_TURNS);
        assertThat(n.get("tokens").get("0").size()).isZero();
        assertThat(has(n.withArray("away"), 0)).isFalse();
        assertThat(n.withArray("log").findValuesAsText("t")).contains("eliminated");
        assertThat(n.path("phase").asText()).isNotEqualTo("DONE");          // two players left: the match goes on
        assertThat(n.path("turnSeat").asInt()).isNotZero();
        assertThat(engine.canAct(s, 0)).isFalse();
        final String out = s;
        assertThatThrownBy(() -> engine.apply(out, 0, "{\"roll\":true}", t0)).hasMessageContaining("eliminated");
        // the rest of the match never hands seat 0 a turn again
        String t = s;
        for (int i = 0; i < 40 && !node(t).path("phase").asText().equals("DONE"); i++) {
            assertThat(node(t).path("turnSeat").asInt()).isNotZero();
            t = engine.tick(t, Instant.ofEpochMilli(node(t).path("turnEndsAt").asLong()));
        }
    }

    @Test
    void imBackOrAnyOwnActionResetsTheRobotCount() {
        String s = engine.init(humans(0, 1), "CLASSIC", 3L, t0);
        s = engine.tick(s, t0.plusSeconds(30));                // seat 0 away, robot 1
        s = timeOutUntilTurnOf(s, 0);                          // seat 1 timed out too (away), back at seat 0
        assertThat(node(s).path("robotTurns").path("0").asInt()).isEqualTo(1);
        // "I'm back" is accepted even off-turn; for the player on turn it restores the full 30 s
        String back = engine.apply(s, 0, "{\"back\":true}", t0.plusSeconds(100));
        ObjectNode b = node(back);
        assertThat(has(b.withArray("away"), 0)).isFalse();
        assertThat(b.path("robotTurns").has("0")).isFalse();
        assertThat(b.path("turnEndsAt").asLong()).isEqualTo(t0.plusSeconds(130).toEpochMilli());
        assertThat(engine.apply(back, 0, "{\"back\":true}", t0)).as("nothing to change").isEqualTo(back);
        String offTurn = engine.apply(back, 1, "{\"back\":true}", t0.plusSeconds(100));
        assertThat(has(node(offTurn).withArray("away"), 1)).isFalse();
        // rolling yourself also counts as being back
        String rolled = engine.apply(s, 0, "{\"roll\":true}", t0.plusSeconds(100));
        assertThat(has(node(rolled).withArray("away"), 0)).isFalse();
    }

    @Test
    void computerPlayersAreNeverAwayAndATableOfOnlyBotsEnds() {
        UUID bot = BotUsers.ALL.get(0).id();
        String s = engine.init(List.of(new Seat(0, UUID.randomUUID(), null), new Seat(1, bot, null), new Seat(2, BotUsers.ALL.get(1).id(), null)), "CLASSIC", 5L, t0);
        assertThat(node(s).get("bots").toString()).isEqualTo("[1,2]");
        // the human leaves: two computer players would play on for nobody, so the match ends at once
        String left = engine.leave(s, 0, t0);
        assertThat(node(left).path("phase").asText()).isEqualTo("DONE");
        assertThat(engine.result(left)).isPresent();
        // a bot that times out is not marked away
        String t = engine.init(List.of(new Seat(0, UUID.randomUUID(), null), new Seat(1, bot, null)), "CLASSIC", 5L, t0);
        t = engine.tick(t, t0.plusSeconds(30));
        t = engine.tick(t, Instant.ofEpochMilli(node(t).path("turnEndsAt").asLong()));
        ObjectNode n = node(t);
        assertThat(has(n.withArray("away"), 1)).isFalse();
        assertThat(n.path("robotTurns").has("1")).isFalse();
    }

    @Test
    void viewCarriesAwayRobotTurnsAndTheLimit() {
        String s = engine.tick(engine.init(humans(0, 1), "QUICK", 9L, t0), t0.plusSeconds(31));
        ObjectNode v = (ObjectNode) engine.view(s, 1);
        assertThat(v.get("maxRobotTurns").asInt()).isEqualTo(5);
        assertThat(v.get("away").size()).isPositive();
        assertThat(v.has("robotTurns")).isTrue();
        assertThat(v.has("eliminated")).isTrue();
    }
}
