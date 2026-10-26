package com.exiwave.games.room.engine;

import com.exiwave.games.GameType;
import com.exiwave.games.engine.Json;
import com.exiwave.games.room.engine.chess.Board;
import com.exiwave.games.room.engine.chess.ChessBot;
import com.exiwave.games.room.engine.chess.ChessEngine;
import com.exiwave.games.room.engine.chess.Fen;
import com.exiwave.games.room.engine.chess.Move;
import com.exiwave.games.room.engine.sudoku.SudokuEngine;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.springframework.stereotype.Component;

import java.time.Instant;
import java.util.*;

/**
 * Decides what a computer player does and when. Stateless: everything is derived from the room's
 * engine state (which carries the seed) plus the seat and difficulty, so a room replays identically in
 * tests and nothing extra has to be persisted. {@link #plan} answers "the bot on this seat should send
 * this payload at this instant" (or nothing when it isn't the bot's move); {@link com.exiwave.games.room.RoomService}
 * applies it through the normal {@code engine.apply} path on the first tick at or after {@code dueAt}.
 * <p>Timing: a bot "thinks" for a difficulty-dependent delay after the moment it could first act (Ludo:
 * start of the current phase; Blitz: round open, green light or the end of the memory flash). In Blitz
 * it answers correctly with the difficulty's accuracy and reports a reaction time from its range; a
 * wrong LIGHTNING_TAP is a premature tap. Delays stay far below the engines' timeouts, so a bot never times out.
 * <p>Chess: {@link ChessBot} (minimax) after the usual thinking delay; the search only runs once the move is due
 * (see {@link #plan(GameType, String, int, BotDifficulty, Instant)}) so a waiting bot costs nothing per tick.
 * Sudoku: one correct cell per interval of the difficulty, EASY slipping up now and then; never a hint.
 */
@Component
public class BotPlayer {
    /** What to send on behalf of a bot seat and the earliest moment to send it. */
    public record Move(Instant dueAt, String payload) {}

    private final LudoEngine ludo;
    private final ChessEngine chess;
    private final SudokuEngine sudoku;

    public BotPlayer(LudoEngine ludo, ChessEngine chess, SudokuEngine sudoku) { this.ludo = ludo; this.chess = chess; this.sudoku = sudoku; }

    /** The bot's next move regardless of time (chess searches at once). */
    public Optional<Move> plan(GameType game, String state, int seat, BotDifficulty difficulty) { return plan(game, state, seat, difficulty, null); }

    /**
     * The bot's next move; with {@code now} given, a chess move that is not yet due comes back with an
     * empty payload-free placeholder ({@code dueAt} in the future, payload null) so the caller skips it cheaply.
     */
    public Optional<Move> plan(GameType game, String state, int seat, BotDifficulty difficulty, Instant now) {
        ObjectNode s = Json.read(state);
        return switch (game) {
            case LUDO -> ludo(s, seat, difficulty);
            case BLITZ -> blitz(s, seat, difficulty);
            case CHESS -> chess(s, seat, difficulty, now);
            case SUDOKU -> sudoku(s, seat, difficulty);
            default -> Optional.empty();
        };
    }

    // ------------------------------------------------------------------ Chess

    private Optional<Move> chess(ObjectNode s, int seat, BotDifficulty d, Instant now) {
        if (!chess.canAct(Json.write(s), seat)) return Optional.empty();
        long turnStart = s.path("turnStartedAt").asLong();
        SplittableRandom rng = rng(s.path("seed").asLong(), seat, s.path("ply").asLong());
        Instant due = Instant.ofEpochMilli(turnStart + delay(rng, d));
        if (now != null && now.isBefore(due)) return Optional.of(new Move(due, null));
        Board b = Fen.parse(s.path("fen").asText());
        com.exiwave.games.room.engine.chess.Move m = ChessBot.choose(b, d, rng);
        if (m == null) return Optional.empty();
        ObjectNode payload = Json.MAPPER.createObjectNode();
        payload.put("from", Board.name(m.from()));
        payload.put("to", Board.name(m.to()));
        if (m.promotion() != 0) payload.put("promotion", String.valueOf(Fen.letter(m.promotion())));
        return Optional.of(new Move(due, Json.write(payload)));
    }

    // ------------------------------------------------------------------ Sudoku

    private Optional<Move> sudoku(ObjectNode s, int seat, BotDifficulty d) {
        if (!sudoku.canAct(Json.write(s), seat)) return Optional.empty();
        String k = String.valueOf(seat);
        String board = s.path("boards").path(k).asText(), solution = s.path("solution").asText();
        List<Integer> empty = new ArrayList<>();
        for (int i = 0; i < 81; i++) if (board.charAt(i) == '0') empty.add(i);
        if (empty.isEmpty()) return Optional.empty();
        SplittableRandom rng = rng(s.path("seed").asLong(), seat, s.path("moves").path(k).asLong());
        long delay = d.sudokuMinMs + rng.nextInt(d.sudokuMaxMs - d.sudokuMinMs + 1);
        Instant due = Instant.ofEpochMilli(s.path("lastAt").path(k).asLong() + delay);
        int cell = empty.get(rng.nextInt(empty.size()));
        int right = solution.charAt(cell) - '0';
        // an EASY bot slips now and then, but never so often that it eliminates itself
        boolean slip = rng.nextDouble() < d.sudokuMistakeChance && s.path("mistakes").path(k).asInt() < SudokuEngine.MAX_MISTAKES - 1;
        int v = slip ? 1 + (right + rng.nextInt(8)) % 9 : right;
        return Optional.of(new Move(due, "{\"r\":" + cell / 9 + ",\"c\":" + cell % 9 + ",\"v\":" + v + "}"));
    }

    // ------------------------------------------------------------------ Ludo

    private Optional<Move> ludo(ObjectNode s, int seat, BotDifficulty d) {
        if (!ludo.canAct(Json.write(s), seat)) return Optional.empty();
        String phase = s.path("phase").asText();
        long turnStart = s.path("turnEndsAt").asLong() - LudoEngine.TURN_SECONDS * 1000L;
        // One stream per (seed, seat, roll count, phase): the same situation always gets the same delay and pick.
        SplittableRandom rng = rng(s.path("seed").asLong(), seat, s.path("rolls").asLong() * 2 + (phase.equals("MOVE") ? 1 : 0));
        Instant due = Instant.ofEpochMilli(turnStart + delay(rng, d));
        if (phase.equals("ROLL")) return Optional.of(new Move(due, "{\"roll\":true}"));
        ArrayNode legal = s.withArray("legalTokens");
        if (legal.isEmpty()) return Optional.empty();
        int dice = s.path("dice").asInt();
        int token = switch (d) {
            case EASY -> legal.get(rng.nextInt(legal.size())).asInt();
            case NORMAL -> ludo.bestToken(s, seat, dice, legal);
            case HARD -> hardToken(s, seat, dice, legal);
        };
        return Optional.of(new Move(due, "{\"token\":" + token + "}"));
    }

    /**
     * NORMAL's preferences (home-in &gt; capture &gt; leave base &gt; furthest) refined by position safety:
     * landing on a safe square or in the home column is rewarded, stopping 1–6 squares in front of an
     * opponent token is penalised, and moving a token out of such danger is rewarded.
     */
    int hardToken(ObjectNode s, int seat, int dice, ArrayNode legal) {
        ArrayNode mine = s.withObject("tokens").withArray(String.valueOf(seat));
        int best = legal.get(0).asInt(), bestScore = Integer.MIN_VALUE;
        for (JsonNode n : legal) {
            int i = n.asInt(), from = mine.get(i).asInt();
            int to = from < 0 ? 0 : from + dice;
            int score;
            if (to == LudoEngine.HOME) score = 4_000;
            else if (from >= 0 && to <= LudoEngine.TRACK_END && !LudoEngine.isSafe(LudoEngine.absolute(seat, to)) && ludo.opponentOn(s, seat, to)) score = 3_000;
            else if (from < 0) score = 2_000;
            else score = 1_000 + from;
            boolean safeAfter = to > LudoEngine.TRACK_END || LudoEngine.isSafe(LudoEngine.absolute(seat, to));
            if (safeAfter) score += 500;
            else if (ludo.threatened(s, seat, to)) score -= 1_200;
            if (from >= 0 && ludo.threatened(s, seat, from)) score += 700;      // get out of harm's way
            if (score > bestScore) { bestScore = score; best = i; }
        }
        return best;
    }

    // ------------------------------------------------------------------ Blitz

    private Optional<Move> blitz(ObjectNode s, int seat, BotDifficulty d) {
        if (!s.path("phase").asText().equals("PLAY")) return Optional.empty();
        if (contains(s.withArray("left"), seat) || s.path("answers").has(String.valueOf(seat))) return Optional.empty();
        int round = s.path("round").asInt();
        ObjectNode puzzle = (ObjectNode) s.withArray("puzzles").get(round - 1);
        SplittableRandom rng = rng(s.path("seed").asLong(), seat, round);
        boolean correct = rng.nextDouble() < d.accuracy;
        long reaction = d.minReactionMs + rng.nextInt(d.maxReactionMs - d.minReactionMs + 1);
        long opens = s.path("roundOpensAt").asLong();
        long reference = opens;
        ObjectNode payload = Json.MAPPER.createObjectNode();
        payload.put("round", round);
        payload.put("ms", reaction);
        switch (puzzle.path("sub").asText()) {
            case "LIGHTNING_TAP" -> {
                long green = opens + puzzle.path("greenDelayMs").asLong();
                payload.put("answer", "tap");
                // a wrong tap is a jumped gun: well before the light turns
                if (!correct) return Optional.of(new Move(Instant.ofEpochMilli(Math.max(opens, green - 1_000 - rng.nextInt(1_000))), Json.write(payload)));
                reference = green;
            }
            case "MEMORY_RUSH" -> {
                reference = opens + BlitzEngine.MEMORY_SHOW_MS;
                String answer = puzzle.path("answer").asText();
                payload.put("answer", correct ? answer : scramble(answer, rng));
            }
            default -> {
                int right = puzzle.path("answer").asInt(), options = puzzle.withArray("options").size();
                payload.put("answer", correct ? right : (right + 1 + rng.nextInt(Math.max(1, options - 1))) % Math.max(2, options));
            }
        }
        return Optional.of(new Move(Instant.ofEpochMilli(reference + reaction), Json.write(payload)));
    }

    private static String scramble(String answer, SplittableRandom rng) {
        List<String> chars = new ArrayList<>(answer.codePoints().mapToObj(Character::toString).toList());
        if (chars.size() < 2) return answer + "?";
        int i = rng.nextInt(chars.size()), j = (i + 1 + rng.nextInt(chars.size() - 1)) % chars.size();
        Collections.swap(chars, i, j);
        return String.join("", chars);
    }

    // ------------------------------------------------------------------ helpers

    static long delay(SplittableRandom rng, BotDifficulty d) { return d.minDelayMs + rng.nextInt(d.maxDelayMs - d.minDelayMs + 1); }

    static SplittableRandom rng(long seed, int seat, long step) {
        long mixed = seed ^ (0x9E3779B97F4A7C15L * (seat + 1)) ^ (0xC2B2AE3D27D4EB4FL * (step + 1));
        return new SplittableRandom(mixed);
    }

    private static boolean contains(ArrayNode arr, int v) { for (JsonNode n : arr) if (n.asInt() == v) return true; return false; }
}
