package com.exiwave.games.room.engine;

import com.exiwave.common.error.ApiException;
import com.exiwave.common.security.BotUsers;
import com.exiwave.games.GameType;
import com.exiwave.games.engine.Json;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.time.Instant;
import java.util.*;

/**
 * Ludo for 2–4 seats. Rules: tokens start in base; a 6 is needed to leave it (any roll in QUICK);
 * the track is 51 squares relative to the seat's own start (0..50), then a 6-square home column
 * (51..56) and home (57) which must be hit exactly. Extra turn on a 6, on a capture and on bringing a
 * token home; three 6s in a row forfeit the turn. Landing on opponent tokens on a non-safe square sends
 * them back to base (no blocks). Safe squares: the 4 start squares and the 4 stars (absolute 8/21/34/47).
 * Modes: CLASSIC (4 tokens), QUICK (2 tokens, leave base on any roll), TEAM (seats 0+2 vs 1+3; the team
 * wins when both members are home). A turn lasts {@value #TURN_SECONDS}s; {@link #tick} then auto-rolls
 * and auto-moves (home-in &gt; capture &gt; leave base &gt; furthest). Players who left are skipped and
 * their tokens frozen; when one active player remains the match ends. Finishing order is the ranking;
 * score by place: 10/6/3/1.
 * <p>Away and the robot (tester round 23 Nov): a human whose turn times out is marked <em>away</em> and a robot
 * plays that turn for them; while away, their later turns are played by the robot after only
 * {@value #AWAY_TURN_SECONDS}s. After {@value #MAX_ROBOT_TURNS} robot turns in a row the player is
 * <em>eliminated</em>: their tokens leave the board, they are skipped like a leaver and ranked last. Any action of
 * their own (or {@code {"back":true}}, accepted at any time) clears away and resets the count. Computer players
 * ({@link BotUsers}) are never marked away. When only computer players remain the match ends.
 * <p>Payloads: {@code {"roll":true}} in phase ROLL, {@code {"token":0..3}} in phase MOVE. Dice come from
 * {@code SplittableRandom(seed)} — the n-th roll is reproducible for a seed (see {@link #dice}).
 */
@Component
public class LudoEngine implements RoomEngine {
    public static final int TRACK_END = 50;      // last track square (relative)
    public static final int HOME = 57;
    public static final int TURN_SECONDS = 30;
    public static final int[] PLACE_POINTS = {10, 6, 3, 1};
    /** Robot turns an away player gets before elimination. */
    public static final int MAX_ROBOT_TURNS = 5;
    /** How long the robot waits before playing an away player's turn (they can still tap "I'm back"). */
    public static final int AWAY_TURN_SECONDS = 4;
    static final int LOG_SIZE = 10;
    private static final Set<Integer> SAFE = Set.of(0, 13, 26, 39, 8, 21, 34, 47);

    @Override public GameType type() { return GameType.LUDO; }

    /** The {@code n}-th dice value (0-based) for a seed: 1..6. */
    public static int dice(long seed, int n) {
        SplittableRandom r = new SplittableRandom(seed);
        for (int i = 0; i < n; i++) r.nextInt(6);
        return r.nextInt(6) + 1;
    }

    @Override
    public String init(List<Seat> seats, String mode, long seed, Instant now) {
        if (seats.size() < 2 || seats.size() > 4) throw ApiException.badRequest("Ludo needs 2 to 4 players.");
        String m = mode == null ? "CLASSIC" : mode.toUpperCase();
        if (m.equals("TEAM") && seats.size() != 4) throw ApiException.badRequest("Team Ludo needs exactly 4 players.");
        int tokensPer = m.equals("QUICK") ? 2 : 4;
        ObjectNode s = Json.MAPPER.createObjectNode();
        s.put("mode", m);
        s.put("seed", seed);
        s.put("rolls", 0);
        s.put("tokensPer", tokensPer);
        ArrayNode seatArr = s.putArray("seats");
        ObjectNode teams = s.putObject("teams");
        ObjectNode tokens = s.putObject("tokens");
        ArrayNode bots = s.putArray("bots");
        for (Seat seat : seats) {
            seatArr.add(seat.seat());
            if (BotUsers.isBot(seat.userId())) bots.add(seat.seat());
            if (m.equals("TEAM")) teams.put(String.valueOf(seat.seat()), seat.seat() % 2);
            else if (seat.team() != null) teams.put(String.valueOf(seat.seat()), seat.team());
            ArrayNode t = tokens.putArray(String.valueOf(seat.seat()));
            for (int i = 0; i < tokensPer; i++) t.add(-1);
        }
        s.put("phase", "ROLL");
        s.put("turnSeat", seats.get(0).seat());
        s.putNull("dice");
        s.putNull("lastRoll");
        s.putArray("legalTokens");
        s.put("sixes", 0);
        s.put("turnEndsAt", now.plusSeconds(TURN_SECONDS).toEpochMilli());
        s.putArray("finished");
        s.putArray("left");
        s.putArray("away");
        s.putObject("robotTurns");
        s.putArray("eliminated");
        s.putArray("log");
        return Json.write(s);
    }

    // ------------------------------------------------------------------ actions

    @Override
    public String apply(String state, int seat, String payloadJson, Instant now) {
        ObjectNode s = Json.read(state);
        if (isDone(s)) throw ApiException.invalidState("The match is over.");
        if (contains(s.withArray("eliminated"), seat)) throw ApiException.invalidState("You were eliminated from this match.");
        if (contains(s.withArray("left"), seat)) throw ApiException.invalidState("You left this match.");
        ObjectNode p = Json.read(payloadJson);
        if (p.path("back").asBoolean(false)) {
            if (!comeBack(s, seat, now)) return state;
            return Json.write(s);
        }
        if (s.path("turnSeat").asInt() != seat) throw ApiException.invalidState("Not your turn.");
        comeBack(s, seat, now);
        String phase = s.path("phase").asText();
        if (p.path("roll").asBoolean(false)) {
            if (!phase.equals("ROLL")) throw ApiException.invalidState("Move a token first.");
            roll(s, now);
        } else if (p.has("token")) {
            if (!phase.equals("MOVE")) throw ApiException.invalidState("Roll the dice first.");
            int token = Json.requireInt(p, "token", 0, s.path("tokensPer").asInt() - 1);
            if (!contains(s.withArray("legalTokens"), token)) throw ApiException.invalidState("That token can't move.");
            move(s, seat, token, now);
        } else {
            throw ApiException.badRequest("Send {\"roll\":true} or {\"token\":n}.");
        }
        return Json.write(s);
    }

    @Override
    public String tick(String state, Instant now) {
        ObjectNode s = Json.read(state);
        if (isDone(s) || now.toEpochMilli() < s.path("turnEndsAt").asLong()) return state;
        int seat = s.path("turnSeat").asInt();
        boolean bot = contains(s.withArray("bots"), seat);
        int robot = 0;
        if (bot) {
            log(s, "timeout", seat, null);
        } else {
            // A human ran out of time: they are away and the robot plays this turn for them (chance n of 5).
            if (!contains(s.withArray("away"), seat)) { s.withArray("away").add(seat); log(s, "away", seat, null); }
            robot = s.withObject("robotTurns").path(String.valueOf(seat)).asInt(0) + 1;
            s.withObject("robotTurns").put(String.valueOf(seat), robot);
            log(s, "robot", seat, robot);
        }
        // Auto-play the whole turn chain (extra turns included) so an idle player can't stall the table.
        for (int guard = 0; guard < 12 && !isDone(s) && s.path("turnSeat").asInt() == seat; guard++) {
            if (s.path("phase").asText().equals("ROLL")) roll(s, now);
            else move(s, seat, bestToken(s, seat, s.path("dice").asInt(), s.withArray("legalTokens")), now);
        }
        if (!bot && robot >= MAX_ROBOT_TURNS && !isDone(s) && !contains(s.withArray("finished"), seat)) eliminate(s, seat, now);
        return Json.write(s);
    }

    /** The player is active again: no longer away, the robot count starts over. Returns whether anything changed. */
    private boolean comeBack(ObjectNode s, int seat, Instant now) {
        ArrayNode away = s.withArray("away");
        boolean was = contains(away, seat);
        if (was) {
            for (int i = away.size() - 1; i >= 0; i--) if (away.get(i).asInt() == seat) away.remove(i);
            log(s, "back", seat, null);
            if (s.path("turnSeat").asInt() == seat) s.put("turnEndsAt", now.plusSeconds(TURN_SECONDS).toEpochMilli());
        }
        boolean counted = s.withObject("robotTurns").path(String.valueOf(seat)).asInt(0) > 0;
        if (counted) s.withObject("robotTurns").remove(String.valueOf(seat));
        return was || counted;
    }

    /** Five robot turns used up: the seat is out — tokens removed from the board, skipped from now on, ranked with the leavers. */
    private void eliminate(ObjectNode s, int seat, Instant now) {
        if (contains(s.withArray("eliminated"), seat)) return;
        s.withArray("eliminated").add(seat);
        if (!contains(s.withArray("left"), seat)) s.withArray("left").add(seat);
        ArrayNode away = s.withArray("away");
        for (int i = away.size() - 1; i >= 0; i--) if (away.get(i).asInt() == seat) away.remove(i);
        s.withObject("tokens").putArray(String.valueOf(seat));
        log(s, "eliminated", seat, null);
        if (!checkEnd(s) && s.path("turnSeat").asInt() == seat) nextTurn(s, now);
    }

    /** Turn length for a seat: short while the robot is standing in for an away player. */
    private static int turnSeconds(ObjectNode s, int seat) {
        return contains(s.withArray("away"), seat) ? AWAY_TURN_SECONDS : TURN_SECONDS;
    }

    @Override
    public String leave(String state, int seat, Instant now) {
        ObjectNode s = Json.read(state);
        if (isDone(s) || contains(s.withArray("left"), seat)) return state;
        s.withArray("left").add(seat);
        log(s, "left", seat, null);
        if (!checkEnd(s) && s.path("turnSeat").asInt() == seat) nextTurn(s, now);
        return Json.write(s);
    }

    @Override
    public boolean canAct(String state, int seat) {
        ObjectNode s = Json.read(state);
        return !isDone(s) && s.path("turnSeat").asInt() == seat && !contains(s.withArray("left"), seat);
    }

    /** Ludo has no hidden information; only the RNG seed stays on the server. */
    @Override
    public Object view(String state, int seat) {
        ObjectNode s = Json.read(state);
        s.remove("seed");
        s.remove("rolls");
        s.put("mySeat", seat);
        s.put("maxRobotTurns", MAX_ROBOT_TURNS);
        return s;
    }

    @Override
    public Optional<Result> result(String state) {
        ObjectNode s = Json.read(state);
        if (!isDone(s)) return Optional.empty();
        List<Integer> ranking = new ArrayList<>();
        s.withArray("ranking").forEach(n -> ranking.add(n.asInt()));
        Map<Integer, Integer> ranks = new LinkedHashMap<>(), scores = new LinkedHashMap<>();
        s.path("ranks").fields().forEachRemaining(e -> ranks.put(Integer.parseInt(e.getKey()), e.getValue().asInt()));
        s.path("scores").fields().forEachRemaining(e -> scores.put(Integer.parseInt(e.getKey()), e.getValue().asInt()));
        return Optional.of(new Result(ranking, ranks, scores));
    }

    // ------------------------------------------------------------------ rules

    private void roll(ObjectNode s, Instant now) {
        int seat = s.path("turnSeat").asInt();
        int n = s.path("rolls").asInt();
        int d = dice(s.path("seed").asLong(), n);
        s.put("rolls", n + 1);
        s.put("lastRoll", d);
        s.put("dice", d);
        int sixes = d == 6 ? s.path("sixes").asInt() + 1 : 0;
        s.put("sixes", sixes);
        log(s, "roll", seat, d);
        if (sixes >= 3) {
            log(s, "threeSixes", seat, null);
            nextTurn(s, now);
            return;
        }
        List<Integer> legal = legalTokens(s, seat, d);
        if (legal.isEmpty()) {
            log(s, "noMove", seat, d);
            if (d == 6) sameSeatAgain(s, now); else nextTurn(s, now);
            return;
        }
        ArrayNode arr = s.putArray("legalTokens");
        legal.forEach(arr::add);
        s.put("phase", "MOVE");
        s.put("turnEndsAt", now.plusSeconds(turnSeconds(s, seat)).toEpochMilli());
    }

    private void move(ObjectNode s, int seat, int token, Instant now) {
        int d = s.path("dice").asInt();
        ArrayNode mine = s.withObject("tokens").withArray(String.valueOf(seat));
        int from = mine.get(token).asInt();
        int to = from < 0 ? 0 : from + d;
        mine.set(token, to);
        boolean captured = false, home = false;
        if (to <= TRACK_END && !SAFE.contains(absolute(seat, to))) captured = capture(s, seat, to);
        if (to == HOME) {
            home = true;
            boolean allHome = true;
            for (JsonNode t : mine) if (t.asInt() != HOME) allHome = false;
            if (allHome) { s.withArray("finished").add(seat); log(s, "finished", seat, null); }
        }
        log(s, captured ? "capture" : home ? "home" : "move", seat, token);
        if (checkEnd(s)) return;
        boolean extra = (d == 6 || captured || home) && !contains(s.withArray("finished"), seat);
        if (extra) sameSeatAgain(s, now); else nextTurn(s, now);
    }

    /** Sends every opponent token standing on {@code seat}'s square {@code pos} back to base. */
    private boolean capture(ObjectNode s, int seat, int pos) {
        int abs = absolute(seat, pos);
        ObjectNode tokens = s.withObject("tokens");
        Integer myTeam = team(s, seat);
        boolean any = false;
        for (JsonNode sn : s.withArray("seats")) {
            int other = sn.asInt();
            if (other == seat || (myTeam != null && myTeam.equals(team(s, other)))) continue;
            ArrayNode theirs = tokens.withArray(String.valueOf(other));
            for (int j = 0; j < theirs.size(); j++) {
                int p = theirs.get(j).asInt();
                if (p >= 0 && p <= TRACK_END && absolute(other, p) == abs) { theirs.set(j, -1); any = true; }
            }
        }
        return any;
    }

    List<Integer> legalTokens(ObjectNode s, int seat, int d) {
        boolean quick = s.path("mode").asText().equals("QUICK");
        List<Integer> out = new ArrayList<>();
        ArrayNode mine = s.withObject("tokens").withArray(String.valueOf(seat));
        for (int i = 0; i < mine.size(); i++) {
            int p = mine.get(i).asInt();
            if (p == HOME) continue;
            if (p < 0) { if (d == 6 || quick) out.add(i); }
            else if (p + d <= HOME) out.add(i);
        }
        return out;
    }

    /** Auto-move preference: home-in, then capture, then leave base, then the furthest token. */
    int bestToken(ObjectNode s, int seat, int d, ArrayNode legal) {
        ArrayNode mine = s.withObject("tokens").withArray(String.valueOf(seat));
        int best = legal.get(0).asInt(), bestScore = Integer.MIN_VALUE;
        for (JsonNode n : legal) {
            int i = n.asInt(), p = mine.get(i).asInt();
            int to = p < 0 ? 0 : p + d;
            int score;
            if (to == HOME) score = 4_000;
            else if (p >= 0 && to <= TRACK_END && !SAFE.contains(absolute(seat, to)) && opponentOn(s, seat, to)) score = 3_000;
            else if (p < 0) score = 2_000;
            else score = 1_000 + p;
            if (score > bestScore) { bestScore = score; best = i; }
        }
        return best;
    }

    /**
     * Whether an opponent token on the open track stands 1–6 squares behind {@code seat}'s relative
     * square {@code pos}, i.e. could capture a token stopping there with its next roll. Safe squares and
     * the home column are never threatened. Used by the HARD bot.
     */
    boolean threatened(ObjectNode s, int seat, int pos) {
        if (pos < 0 || pos > TRACK_END) return false;
        int abs = absolute(seat, pos);
        if (SAFE.contains(abs)) return false;
        Integer myTeam = team(s, seat);
        for (JsonNode sn : s.withArray("seats")) {
            int other = sn.asInt();
            if (other == seat || (myTeam != null && myTeam.equals(team(s, other)))) continue;
            if (contains(s.withArray("left"), other)) continue;
            for (JsonNode t : s.withObject("tokens").withArray(String.valueOf(other))) {
                int p = t.asInt();
                if (p < 0 || p > TRACK_END) continue;
                int behind = (abs - absolute(other, p) + 52) % 52;
                if (behind >= 1 && behind <= 6 && p + behind <= TRACK_END) return true;
            }
        }
        return false;
    }

    boolean opponentOn(ObjectNode s, int seat, int pos) {
        int abs = absolute(seat, pos);
        Integer myTeam = team(s, seat);
        for (JsonNode sn : s.withArray("seats")) {
            int other = sn.asInt();
            if (other == seat || (myTeam != null && myTeam.equals(team(s, other)))) continue;
            for (JsonNode t : s.withObject("tokens").withArray(String.valueOf(other))) {
                int p = t.asInt();
                if (p >= 0 && p <= TRACK_END && absolute(other, p) == abs) return true;
            }
        }
        return false;
    }

    /** Ends the match when a team is home, or at most one active player is left. */
    private boolean checkEnd(ObjectNode s) {
        List<Integer> seats = ints(s.withArray("seats")), finished = ints(s.withArray("finished")), left = ints(s.withArray("left"));
        List<Integer> active = seats.stream().filter(x -> !finished.contains(x) && !left.contains(x)).toList();
        boolean team = s.path("mode").asText().equals("TEAM");
        boolean over;
        if (team) {
            Set<Integer> finishedTeams = new HashSet<>();
            for (int t = 0; t < 2; t++) { final int tt = t; if (seats.stream().filter(x -> team(s, x) == tt).allMatch(finished::contains)) finishedTeams.add(t); }
            over = !finishedTeams.isEmpty() || active.stream().map(x -> team(s, x)).distinct().count() <= 1;
        } else {
            over = active.size() <= 1;
        }
        // Nobody human is left at the table (everyone else left or was eliminated): computer players don't play on alone.
        List<Integer> bots = ints(s.withArray("bots"));
        if (!bots.isEmpty() && active.stream().allMatch(bots::contains)) over = true;
        if (!over) return false;
        // ranking: finished in order, then remaining active by progress, then leavers (last out first)
        List<Integer> ranking = new ArrayList<>(finished);
        active.stream().sorted(Comparator.comparingInt((Integer x) -> progress(s, x)).reversed()).forEach(ranking::add);
        for (int i = left.size() - 1; i >= 0; i--) if (!ranking.contains(left.get(i))) ranking.add(left.get(i));
        Map<Integer, Integer> ranks = new LinkedHashMap<>();
        if (team) {
            int winningTeam = team(s, ranking.get(0));
            List<Integer> ordered = new ArrayList<>();
            ranking.stream().filter(x -> team(s, x) == winningTeam).forEach(ordered::add);
            ranking.stream().filter(x -> team(s, x) != winningTeam).forEach(ordered::add);
            ranking = ordered;
            for (int x : ranking) ranks.put(x, team(s, x) == winningTeam ? 1 : 2);
        } else {
            for (int i = 0; i < ranking.size(); i++) ranks.put(ranking.get(i), i + 1);
        }
        s.put("phase", "DONE");
        s.putNull("dice");
        s.putArray("legalTokens");
        ArrayNode r = s.putArray("ranking");
        ranking.forEach(r::add);
        ObjectNode rk = s.putObject("ranks"), sc = s.putObject("scores");
        ranks.forEach((seat, rank) -> { rk.put(String.valueOf(seat), rank); sc.put(String.valueOf(seat), PLACE_POINTS[Math.min(rank, PLACE_POINTS.length) - 1]); });
        return true;
    }

    private void nextTurn(ObjectNode s, Instant now) {
        List<Integer> seats = ints(s.withArray("seats")), finished = ints(s.withArray("finished")), left = ints(s.withArray("left"));
        int cur = seats.indexOf(s.path("turnSeat").asInt());
        for (int k = 1; k <= seats.size(); k++) {
            int cand = seats.get((cur + k) % seats.size());
            if (!finished.contains(cand) && !left.contains(cand)) {
                s.put("turnSeat", cand);
                s.put("sixes", 0);
                sameSeatAgain(s, now);
                return;
            }
        }
        checkEnd(s);
    }

    private void sameSeatAgain(ObjectNode s, Instant now) {
        s.put("phase", "ROLL");
        s.putNull("dice");
        s.putArray("legalTokens");
        s.put("turnEndsAt", now.plusSeconds(turnSeconds(s, s.path("turnSeat").asInt())).toEpochMilli());
    }

    // ------------------------------------------------------------------ helpers

    static int absolute(int seat, int pos) { return (seat * 13 + pos) % 52; }
    static boolean isSafe(int absolute) { return SAFE.contains(absolute); }
    private static boolean isDone(ObjectNode s) { return s.path("phase").asText().equals("DONE"); }

    private static Integer team(ObjectNode s, int seat) {
        JsonNode t = s.path("teams").get(String.valueOf(seat));
        return t == null || t.isNull() ? null : t.asInt();
    }

    private static int progress(ObjectNode s, int seat) {
        int sum = 0;
        for (JsonNode t : s.withObject("tokens").withArray(String.valueOf(seat))) sum += Math.max(0, t.asInt());
        return sum;
    }

    private static void log(ObjectNode s, String type, int seat, Integer value) {
        ArrayNode log = s.withArray("log");
        ObjectNode e = log.addObject();
        e.put("t", type); e.put("seat", seat);
        if (value != null) e.put("v", value);
        while (log.size() > LOG_SIZE) log.remove(0);
    }

    private static boolean contains(ArrayNode arr, int v) { for (JsonNode n : arr) if (n.asInt() == v) return true; return false; }
    private static List<Integer> ints(ArrayNode arr) { List<Integer> out = new ArrayList<>(); arr.forEach(n -> out.add(n.asInt())); return out; }

    static Duration turnLength() { return Duration.ofSeconds(TURN_SECONDS); }
}
