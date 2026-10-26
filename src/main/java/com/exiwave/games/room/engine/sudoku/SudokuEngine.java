package com.exiwave.games.room.engine.sudoku;

import com.exiwave.common.error.ApiException;
import com.exiwave.games.GameType;
import com.exiwave.games.engine.Json;
import com.exiwave.games.room.engine.RoomEngine;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.time.Instant;
import java.util.*;

/**
 * Sudoku for 1–4 seats racing on the same puzzle (one seat = solo). The puzzle comes from the room
 * seed and the difficulty (clues EASY 40 / NORMAL 32 / HARD 26). Each seat has its own board holding
 * only <em>correct</em> entries: a wrong digit is counted as a mistake and never stored, and the right
 * digit is never revealed. Three mistakes eliminate a player. {@value #MAX_HINTS} hints reveal a random
 * empty cell at a {@value #HINT_PENALTY_MS} ms penalty each. The race ends when a player completes the
 * grid, or when nobody can act any more (eliminated or left), or after {@link #MAX_IDLE} without a move.
 * Ranking: finishers by elapsed time (completion order), then the rest by fewest mistakes, most cells
 * filled, lowest seat; players who left come last. Score = cells filled.
 * <p>Payloads: {@code {"r":0-8,"c":0-8,"v":1-9}} ({@code v:0} is a no-op), {@code {"hint":true}}.
 */
@Component
public class SudokuEngine implements RoomEngine {
    public static final int MAX_HINTS = 3;
    public static final int MAX_MISTAKES = 3;
    public static final long HINT_PENALTY_MS = 30_000L;
    public static final Duration MAX_IDLE = Duration.ofMinutes(30);

    @Override public GameType type() { return GameType.SUDOKU; }

    /** {@code mode} carries the difficulty name (EASY | NORMAL | HARD) — Sudoku has no other mode. */
    @Override
    public String init(List<Seat> seats, String mode, long seed, Instant now) {
        if (seats.isEmpty() || seats.size() > 4) throw ApiException.badRequest("Sudoku takes 1 to 4 players.");
        String difficulty = mode == null || mode.isBlank() ? "NORMAL" : mode.toUpperCase();
        SudokuGenerator.Puzzle puzzle = SudokuGenerator.generate(seed, SudokuGenerator.cluesFor(difficulty));
        ObjectNode s = Json.MAPPER.createObjectNode();
        s.put("seed", seed);
        s.put("difficulty", difficulty);
        s.put("startedAt", now.toEpochMilli());
        s.put("lastActionAt", now.toEpochMilli());
        s.put("solution", puzzle.solution());
        s.put("givens", puzzle.givens());
        ArrayNode seatArr = s.putArray("seats");
        ObjectNode boards = s.putObject("boards"), mistakes = s.putObject("mistakes"), hints = s.putObject("hints"),
                moves = s.putObject("moves"), lastAt = s.putObject("lastAt"), last = s.putObject("last"), finishedAt = s.putObject("finishedAt");
        for (Seat seat : seats) {
            String k = String.valueOf(seat.seat());
            seatArr.add(seat.seat());
            boards.put(k, puzzle.givens());
            mistakes.put(k, 0);
            hints.put(k, 0);
            moves.put(k, 0);
            lastAt.put(k, now.toEpochMilli());
            last.putNull(k);
            finishedAt.putNull(k);
        }
        s.putArray("eliminated");
        s.putArray("left");
        s.putNull("result");
        return Json.write(s);
    }

    // ------------------------------------------------------------------ actions

    @Override
    public String apply(String state, int seat, String payloadJson, Instant now) {
        ObjectNode s = Json.read(state);
        String k = String.valueOf(seat);
        if (!s.path("result").isNull()) throw ApiException.invalidState("The match is over.");
        if (!s.path("boards").has(k)) throw ApiException.forbidden("You're not playing this match.");
        if (contains(s.withArray("left"), seat)) throw ApiException.invalidState("You left this match.");
        if (contains(s.withArray("eliminated"), seat)) throw ApiException.invalidState("You're out of this race.");
        if (!s.path("finishedAt").path(k).isNull()) throw ApiException.invalidState("You've already finished.");
        ObjectNode p = Json.read(payloadJson);
        char[] board = s.path("boards").path(k).asText().toCharArray();
        String solution = s.path("solution").asText(), givens = s.path("givens").asText();
        if (p.path("hint").asBoolean(false)) {
            int used = s.path("hints").path(k).asInt();
            if (used >= MAX_HINTS) throw ApiException.invalidState("No hints left.");
            List<Integer> empty = new ArrayList<>();
            for (int i = 0; i < 81; i++) if (board[i] == '0') empty.add(i);
            if (empty.isEmpty()) throw ApiException.invalidState("Nothing left to reveal.");
            SplittableRandom rng = new SplittableRandom(s.path("seed").asLong() ^ (0x9E3779B97F4A7C15L * (seat + 1)) ^ (0x51ED270B27D4EB4FL * (used + 1)));
            int cell = empty.get(rng.nextInt(empty.size()));
            board[cell] = solution.charAt(cell);
            s.withObject("hints").put(k, used + 1);
            last(s, k, cell / 9, cell % 9, solution.charAt(cell) - '0', true, true);
        } else if (p.has("r") || p.has("c") || p.has("v")) {
            int r = Json.requireInt(p, "r", 0, 8), c = Json.requireInt(p, "c", 0, 8), v = Json.requireInt(p, "v", 0, 9);
            int cell = r * 9 + c;
            if (givens.charAt(cell) != '0') throw ApiException.badRequest("That cell is a given.");
            if (board[cell] != '0') throw ApiException.badRequest("That cell is already filled.");
            if (v == 0) return state;
            boolean ok = solution.charAt(cell) - '0' == v;
            if (ok) board[cell] = (char) ('0' + v);
            else {
                int m = s.path("mistakes").path(k).asInt() + 1;
                s.withObject("mistakes").put(k, m);
                if (m >= MAX_MISTAKES) s.withArray("eliminated").add(seat);
            }
            last(s, k, r, c, v, ok, false);
        } else {
            throw ApiException.badRequest("Send {\"r\",\"c\",\"v\"} or {\"hint\":true}.");
        }
        s.withObject("boards").put(k, new String(board));
        s.withObject("moves").put(k, s.path("moves").path(k).asInt() + 1);
        s.withObject("lastAt").put(k, now.toEpochMilli());
        s.put("lastActionAt", now.toEpochMilli());
        if (new String(board).indexOf('0') < 0) s.withObject("finishedAt").put(k, now.toEpochMilli());
        settle(s);
        return Json.write(s);
    }

    private static void last(ObjectNode s, String k, int r, int c, int v, boolean ok, boolean hint) {
        ObjectNode l = s.withObject("last").putObject(k);
        l.put("r", r); l.put("c", c); l.put("v", v); l.put("ok", ok); l.put("hint", hint);
    }

    @Override
    public String tick(String state, Instant now) {
        ObjectNode s = Json.read(state);
        if (!s.path("result").isNull()) return state;
        if (now.toEpochMilli() - s.path("lastActionAt").asLong() < MAX_IDLE.toMillis()) return state;
        finish(s);
        return Json.write(s);
    }

    @Override
    public String leave(String state, int seat, Instant now) {
        ObjectNode s = Json.read(state);
        ArrayNode left = s.withArray("left");
        if (contains(left, seat)) return state;
        left.add(seat);
        if (s.path("result").isNull()) settle(s);
        return Json.write(s);
    }

    /** Ends the race when someone has completed the grid or nobody can act any more. */
    private void settle(ObjectNode s) {
        boolean someoneDone = false, someoneActive = false;
        for (JsonNode n : s.path("seats")) {
            int seat = n.asInt();
            if (!s.path("finishedAt").path(String.valueOf(seat)).isNull()) someoneDone = true;
            else if (canAct(s, seat)) someoneActive = true;
        }
        if (someoneDone || !someoneActive) finish(s);
    }

    private void finish(ObjectNode s) {
        List<Integer> ranking = ranking(s);
        ObjectNode r = s.putObject("result");
        int first = ranking.get(0);
        if (s.path("finishedAt").path(String.valueOf(first)).isNull()) r.putNull("winnerSeat"); else r.put("winnerSeat", first);
        ArrayNode arr = r.putArray("ranking");
        ranking.forEach(arr::add);
    }

    // ------------------------------------------------------------------ queries

    private boolean canAct(ObjectNode s, int seat) {
        String k = String.valueOf(seat);
        return s.path("result").isNull() && s.path("boards").has(k) && !contains(s.withArray("left"), seat)
                && !contains(s.withArray("eliminated"), seat) && s.path("finishedAt").path(k).isNull();
    }

    @Override public boolean canAct(String state, int seat) { return canAct(Json.read(state), seat); }

    /** Elapsed ms for a seat: finish (or now when unfinished — null here) minus start plus hint penalties. */
    static Long elapsed(ObjectNode s, int seat) {
        String k = String.valueOf(seat);
        JsonNode fin = s.path("finishedAt").path(k);
        if (fin.isNull() || fin.isMissingNode()) return null;
        return fin.asLong() - s.path("startedAt").asLong() + HINT_PENALTY_MS * s.path("hints").path(k).asInt();
    }

    static int filled(ObjectNode s, int seat) {
        String board = s.path("boards").path(String.valueOf(seat)).asText(), givens = s.path("givens").asText();
        int n = 0;
        for (int i = 0; i < 81; i++) if (board.charAt(i) != '0' && givens.charAt(i) == '0') n++;
        return n;
    }

    @Override
    public Object view(String state, int seat) {
        ObjectNode s = Json.read(state);
        String k = String.valueOf(seat);
        ObjectNode v = Json.MAPPER.createObjectNode();
        v.put("difficulty", s.path("difficulty").asText());
        v.put("startedAt", s.path("startedAt").asLong());
        v.put("givens", s.path("givens").asText());
        if (s.path("boards").has(k)) {
            ObjectNode mine = v.putObject("mine");
            mine.put("board", s.path("boards").path(k).asText());
            mine.put("mistakes", s.path("mistakes").path(k).asInt());
            mine.put("hintsLeft", MAX_HINTS - s.path("hints").path(k).asInt());
            mine.put("done", !s.path("finishedAt").path(k).isNull());
            mine.put("eliminated", contains(s.withArray("eliminated"), seat));
            Long elapsed = elapsed(s, seat);
            if (elapsed == null) mine.putNull("elapsedMs"); else mine.put("elapsedMs", elapsed);
            mine.set("last", s.path("last").path(k));
        } else v.putNull("mine");
        ArrayNode others = v.putArray("others");
        for (JsonNode n : s.path("seats")) {
            int o = n.asInt();
            if (o == seat) continue;
            ObjectNode ov = others.addObject();
            ov.put("seat", o);
            ov.put("filled", filled(s, o));
            ov.put("mistakes", s.path("mistakes").path(String.valueOf(o)).asInt());
            ov.put("done", !s.path("finishedAt").path(String.valueOf(o)).isNull());
            ov.put("eliminated", contains(s.withArray("eliminated"), o));
            ov.put("left", contains(s.withArray("left"), o));
        }
        v.set("result", s.path("result"));
        return v;
    }

    @Override
    public Optional<Result> result(String state) {
        ObjectNode s = Json.read(state);
        if (s.path("result").isNull() || s.path("result").isMissingNode()) return Optional.empty();
        List<Integer> ranking = ranking(s);
        Map<Integer, Integer> ranks = new LinkedHashMap<>(), scores = new LinkedHashMap<>();
        for (int i = 0; i < ranking.size(); i++) {
            ranks.put(ranking.get(i), i + 1);
            scores.put(ranking.get(i), filled(s, ranking.get(i)));
        }
        return Optional.of(new Result(ranking, ranks, scores));
    }

    /** Finishers by elapsed, then the rest by fewest mistakes / most filled / seat; leavers last. */
    List<Integer> ranking(ObjectNode s) {
        List<Integer> seats = new ArrayList<>();
        s.path("seats").forEach(n -> seats.add(n.asInt()));
        Comparator<Integer> byTier = Comparator.comparingInt(seat -> contains(s.withArray("left"), seat) ? 2 : elapsed(s, seat) != null ? 0 : 1);
        seats.sort(byTier
                .thenComparingLong(seat -> { Long e = elapsed(s, seat); return e == null ? Long.MAX_VALUE : e; })
                .thenComparingInt(seat -> s.path("mistakes").path(String.valueOf(seat)).asInt())
                .thenComparingInt(seat -> -filled(s, seat))
                .thenComparingInt(seat -> seat));
        return seats;
    }

    static boolean contains(ArrayNode arr, int v) { for (JsonNode n : arr) if (n.asInt() == v) return true; return false; }
}
