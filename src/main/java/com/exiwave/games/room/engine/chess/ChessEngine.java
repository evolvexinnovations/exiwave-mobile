package com.exiwave.games.room.engine.chess;

import com.exiwave.common.error.ApiException;
import com.exiwave.games.GameType;
import com.exiwave.games.engine.Json;
import com.exiwave.games.room.engine.RoomEngine;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.springframework.stereotype.Component;

import java.time.Instant;
import java.util.*;

/**
 * Chess for two seats: the first seat is white. Full rules via {@link Board} (castling, en passant,
 * promotion, check, mate, stalemate), plus the fifty-move rule, threefold repetition (position keys
 * since the last irreversible move), insufficient material, resignation, draw by agreement and a
 * per-player clock of {@value #BANK_MS} ms with a {@value #INCREMENT_MS} ms increment per move. The
 * state keeps each bank as of the start of the current turn and {@code turnStartedAt}; the side to move
 * is charged when it moves, and {@link #tick} flags it when its bank runs dry (a win for the opponent,
 * or a draw when the opponent has no mating material).
 * <p>Payloads: {@code {"from":"e2","to":"e4","promotion":"q"?}}, {@code {"resign":true}},
 * {@code {"offerDraw":true}}, {@code {"acceptDraw":true}}, {@code {"declineDraw":true}}. Any move declines a pending offer.
 */
@Component
public class ChessEngine implements RoomEngine {
    public static final long BANK_MS = 10 * 60_000L;
    public static final long INCREMENT_MS = 5_000L;
    public static final int MOVES_KEPT = 200;

    @Override public GameType type() { return GameType.CHESS; }

    @Override
    public String init(List<Seat> seats, String mode, long seed, Instant now) {
        if (seats.size() != 2) throw ApiException.badRequest("Chess needs exactly 2 players.");
        ObjectNode s = Json.MAPPER.createObjectNode();
        s.put("seed", seed);
        ArrayNode seatArr = s.putArray("seats");
        seatArr.add(seats.get(0).seat()).add(seats.get(1).seat());
        s.put("fen", Fen.START);
        s.put("ply", 0);
        s.putArray("moves");
        s.putArray("keys").add(Zobrist.key(Board.initial()));
        ObjectNode clocks = s.putObject("clocks");
        clocks.put("w", BANK_MS);
        clocks.put("b", BANK_MS);
        s.put("turnStartedAt", now.toEpochMilli());
        s.putNull("drawOffer");
        ObjectNode captured = s.putObject("captured");
        captured.putArray("w");
        captured.putArray("b");
        s.putNull("lastMove");
        s.putNull("result");
        s.putArray("left");
        return Json.write(s);
    }

    // ------------------------------------------------------------------ actions

    @Override
    public String apply(String state, int seat, String payloadJson, Instant now) {
        ObjectNode s = Json.read(state);
        if (!s.path("result").isNull()) throw ApiException.invalidState("The match is over.");
        int colour = colourOf(s, seat);
        if (colour == 0) throw ApiException.forbidden("You're not playing this match.");
        if (contains(s.withArray("left"), seat)) throw ApiException.invalidState("You left this match.");
        ObjectNode p = Json.read(payloadJson);
        Board b = Fen.parse(s.path("fen").asText());
        if (timedOut(s, b, now)) { flag(s, b); return Json.write(s); }
        if (p.path("resign").asBoolean(false)) {
            finish(s, -colour, "resignation");
        } else if (p.path("offerDraw").asBoolean(false)) {
            JsonNode offer = s.path("drawOffer");
            if (!offer.isNull() && offer.asInt() != seat) finish(s, 0, "agreement");    // both offered: agreed
            else s.put("drawOffer", seat);
        } else if (p.path("acceptDraw").asBoolean(false)) {
            JsonNode offer = s.path("drawOffer");
            if (offer.isNull() || offer.asInt() == seat) throw ApiException.invalidState("No draw offer to accept.");
            finish(s, 0, "agreement");
        } else if (p.path("declineDraw").asBoolean(false)) {
            JsonNode offer = s.path("drawOffer");
            if (!offer.isNull() && offer.asInt() != seat) s.putNull("drawOffer");
        } else if (p.has("from") || p.has("to")) {
            if (b.side() != colour) throw ApiException.invalidState("Not your turn.");
            int from = Board.square(p.path("from").asText(null)), to = Board.square(p.path("to").asText(null));
            if (from < 0 || to < 0) throw ApiException.badRequest("Squares are a1–h8.");
            int promo = 0;
            if (p.hasNonNull("promotion")) {
                String pr = p.path("promotion").asText().toLowerCase();
                promo = pr.length() == 1 ? Fen.kind(pr.charAt(0)) : 0;
                if (promo < Board.KNIGHT || promo > Board.QUEEN) throw ApiException.badRequest("promotion must be q, r, b or n.");
            }
            Move m = b.find(from, to, promo);
            if (m == null) throw ApiException.badRequest("Illegal move.");
            move(s, b, m, now);
        } else {
            throw ApiException.badRequest("Send {\"from\",\"to\"}, {\"resign\":true}, {\"offerDraw\":true} or {\"acceptDraw\":true}.");
        }
        return Json.write(s);
    }

    private void move(ObjectNode s, Board b, Move m, Instant now) {
        String san = San.of(b, m);
        int captured = b.captured(m);
        boolean irreversible = Math.abs(b.at(m.from())) == Board.PAWN || captured != 0;
        Board next = b.play(m);
        String side = b.side() == Board.WHITE ? "w" : "b";
        long remaining = s.path("clocks").path(side).asLong() - (now.toEpochMilli() - s.path("turnStartedAt").asLong());
        s.withObject("clocks").put(side, Math.max(0, remaining) + INCREMENT_MS);
        s.put("turnStartedAt", now.toEpochMilli());
        s.put("fen", Fen.write(next));
        s.put("ply", s.path("ply").asInt() + 1);
        ArrayNode moves = s.withArray("moves");
        moves.add(san);
        while (moves.size() > MOVES_KEPT) moves.remove(0);
        if (captured != 0) s.withObject("captured").withArray(side).add(String.valueOf(Fen.symbol(captured)));
        ObjectNode last = s.putObject("lastMove");
        last.put("from", Board.name(m.from()));
        last.put("to", Board.name(m.to()));
        last.put("san", san);
        s.putNull("drawOffer");
        long key = Zobrist.key(next);
        ArrayNode keys = irreversible ? s.putArray("keys") : s.withArray("keys");
        keys.add(key);
        int repeats = 0;
        for (JsonNode k : keys) if (k.asLong() == key) repeats++;

        if (next.legalMoves().isEmpty()) finish(s, next.inCheck() ? b.side() : 0, next.inCheck() ? "checkmate" : "stalemate");
        else if (next.insufficientMaterial()) finish(s, 0, "insufficient_material");
        else if (repeats >= 3) finish(s, 0, "threefold");
        else if (next.halfmove() >= 100) finish(s, 0, "fifty_moves");
    }

    @Override
    public String tick(String state, Instant now) {
        ObjectNode s = Json.read(state);
        if (!s.path("result").isNull()) return state;
        Board b = Fen.parse(s.path("fen").asText());
        if (!timedOut(s, b, now)) return state;
        flag(s, b);
        return Json.write(s);
    }

    @Override
    public String leave(String state, int seat, Instant now) {
        ObjectNode s = Json.read(state);
        ArrayNode left = s.withArray("left");
        if (contains(left, seat)) return state;
        left.add(seat);
        int colour = colourOf(s, seat);
        if (s.path("result").isNull() && colour != 0) finish(s, -colour, "abandoned");
        return Json.write(s);
    }

    private static boolean timedOut(ObjectNode s, Board b, Instant now) {
        return remaining(s, b, now) <= 0;
    }

    private static long remaining(ObjectNode s, Board b, Instant now) {
        String side = b.side() == Board.WHITE ? "w" : "b";
        return s.path("clocks").path(side).asLong() - (now.toEpochMilli() - s.path("turnStartedAt").asLong());
    }

    private static void flag(ObjectNode s, Board b) {
        s.withObject("clocks").put(b.side() == Board.WHITE ? "w" : "b", 0);
        finish(s, b.canMate(-b.side()) ? -b.side() : 0, "timeout");
    }

    /** {@code winner} is a colour or 0 for a draw. */
    private static void finish(ObjectNode s, int winner, String reason) {
        ObjectNode r = s.putObject("result");
        if (winner == 0) r.putNull("winner"); else r.put("winner", winner == Board.WHITE ? "w" : "b");
        r.put("reason", reason);
        s.putNull("drawOffer");
    }

    // ------------------------------------------------------------------ queries

    @Override
    public boolean canAct(String state, int seat) {
        ObjectNode s = Json.read(state);
        if (!s.path("result").isNull() || contains(s.withArray("left"), seat)) return false;
        int colour = colourOf(s, seat);
        return colour != 0 && Fen.parse(s.path("fen").asText()).side() == colour;
    }

    @Override
    public Object view(String state, int seat) {
        ObjectNode s = Json.read(state);
        Board b = Fen.parse(s.path("fen").asText());
        int colour = colourOf(s, seat);
        ObjectNode v = Json.MAPPER.createObjectNode();
        v.put("fen", s.path("fen").asText());
        v.put("turn", b.side() == Board.WHITE ? "w" : "b");
        if (colour == 0) v.putNull("mySide"); else v.put("mySide", colour == Board.WHITE ? "w" : "b");
        v.set("moves", s.path("moves"));
        v.put("ply", s.path("ply").asInt());
        ObjectNode legal = v.putObject("legal");
        if (s.path("result").isNull() && colour == b.side() && !contains(s.withArray("left"), seat)) {
            Map<Integer, LinkedHashSet<Integer>> byFrom = new TreeMap<>();
            for (Move m : b.legalMoves()) byFrom.computeIfAbsent(m.from(), k -> new LinkedHashSet<>()).add(m.to());
            for (var e : byFrom.entrySet()) {
                ArrayNode tos = legal.putArray(Board.name(e.getKey()));
                for (int to : e.getValue()) tos.add(Board.name(to));
            }
        }
        v.put("inCheck", b.inCheck());
        v.set("lastMove", s.path("lastMove"));
        v.set("clocks", s.path("clocks"));
        v.put("turnStartedAt", s.path("turnStartedAt").asLong());
        v.set("drawOffer", s.path("drawOffer"));
        v.set("captured", s.path("captured"));
        v.set("result", s.path("result"));
        v.put("halfmoveClock", b.halfmove());
        return v;
    }

    @Override
    public Optional<Result> result(String state) {
        ObjectNode s = Json.read(state);
        JsonNode r = s.path("result");
        if (r.isMissingNode() || r.isNull()) return Optional.empty();
        int white = s.path("seats").get(0).asInt(), black = s.path("seats").get(1).asInt();
        Map<Integer, Integer> ranks = new LinkedHashMap<>(), scores = new LinkedHashMap<>();
        List<Integer> ranking;
        if (r.path("winner").isNull()) {
            ranking = List.of(white, black);
            ranks.put(white, 1); ranks.put(black, 1);
            scores.put(white, 0); scores.put(black, 0);
        } else {
            int winner = r.path("winner").asText().equals("w") ? white : black, loser = winner == white ? black : white;
            ranking = List.of(winner, loser);
            ranks.put(winner, 1); ranks.put(loser, 2);
            scores.put(winner, 1); scores.put(loser, 0);
        }
        return Optional.of(new Result(ranking, ranks, scores));
    }

    // ------------------------------------------------------------------ helpers

    /** {@link Board#WHITE}, {@link Board#BLACK} or 0 for a non-player. */
    static int colourOf(ObjectNode s, int seat) {
        JsonNode seats = s.path("seats");
        if (seats.get(0).asInt() == seat) return Board.WHITE;
        if (seats.get(1).asInt() == seat) return Board.BLACK;
        return 0;
    }

    static boolean contains(ArrayNode arr, int v) { for (JsonNode n : arr) if (n.asInt() == v) return true; return false; }
}
