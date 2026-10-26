package com.exiwave.games.room.engine.chess;

import com.exiwave.games.room.engine.BotDifficulty;

import java.util.ArrayList;
import java.util.List;
import java.util.SplittableRandom;

/**
 * The computer's chess: negamax with alpha-beta over material plus piece-square tables, captures
 * searched first. EASY looks one ply ahead, breaks ties at random and plays a random legal move a
 * quarter of the time; NORMAL two plies; HARD three. The node budget ({@value #NODE_CAP}) keeps a move
 * well under half a second on a small task — when it runs out the remaining branches are evaluated
 * statically. Deterministic for a given position, difficulty and random stream.
 */
public final class ChessBot {
    public static final int NODE_CAP = 60_000;
    static final int MATE = 100_000;
    private static final int[] VALUE = {0, 100, 320, 330, 500, 900, 0};
    private static final int[] PAWN_PST = {
             0,  0,  0,  0,  0,  0,  0,  0,
             5, 10, 10,-20,-20, 10, 10,  5,
             5, -5,-10,  0,  0,-10, -5,  5,
             0,  0,  0, 20, 20,  0,  0,  0,
             5,  5, 10, 25, 25, 10,  5,  5,
            10, 10, 20, 30, 30, 20, 10, 10,
            50, 50, 50, 50, 50, 50, 50, 50,
             0,  0,  0,  0,  0,  0,  0,  0};
    private static final int[] KNIGHT_PST = {
           -50,-40,-30,-30,-30,-30,-40,-50,
           -40,-20,  0,  5,  5,  0,-20,-40,
           -30,  5, 10, 15, 15, 10,  5,-30,
           -30,  0, 15, 20, 20, 15,  0,-30,
           -30,  5, 15, 20, 20, 15,  5,-30,
           -30,  0, 10, 15, 15, 10,  0,-30,
           -40,-20,  0,  0,  0,  0,-20,-40,
           -50,-40,-30,-30,-30,-30,-40,-50};
    private static final int[] BISHOP_PST = {
           -20,-10,-10,-10,-10,-10,-10,-20,
           -10,  5,  0,  0,  0,  0,  5,-10,
           -10, 10, 10, 10, 10, 10, 10,-10,
           -10,  0, 10, 10, 10, 10,  0,-10,
           -10,  5,  5, 10, 10,  5,  5,-10,
           -10,  0,  5, 10, 10,  5,  0,-10,
           -10,  0,  0,  0,  0,  0,  0,-10,
           -20,-10,-10,-10,-10,-10,-10,-20};
    private static final int[] ROOK_PST = {
             0,  0,  0,  5,  5,  0,  0,  0,
            -5,  0,  0,  0,  0,  0,  0, -5,
            -5,  0,  0,  0,  0,  0,  0, -5,
            -5,  0,  0,  0,  0,  0,  0, -5,
            -5,  0,  0,  0,  0,  0,  0, -5,
            -5,  0,  0,  0,  0,  0,  0, -5,
             5, 10, 10, 10, 10, 10, 10,  5,
             0,  0,  0,  0,  0,  0,  0,  0};
    private static final int[] QUEEN_PST = {
           -20,-10,-10, -5, -5,-10,-10,-20,
           -10,  0,  5,  0,  0,  0,  0,-10,
           -10,  5,  5,  5,  5,  5,  0,-10,
             0,  0,  5,  5,  5,  5,  0, -5,
            -5,  0,  5,  5,  5,  5,  0, -5,
           -10,  0,  5,  5,  5,  5,  0,-10,
           -10,  0,  0,  0,  0,  0,  0,-10,
           -20,-10,-10, -5, -5,-10,-10,-20};
    private static final int[] KING_PST = {
            20, 30, 10,  0,  0, 10, 30, 20,
            20, 20,  0,  0,  0,  0, 20, 20,
           -10,-20,-20,-20,-20,-20,-20,-10,
           -20,-30,-30,-40,-40,-30,-30,-20,
           -30,-40,-40,-50,-50,-40,-40,-30,
           -30,-40,-40,-50,-50,-40,-40,-30,
           -30,-40,-40,-50,-50,-40,-40,-30,
           -30,-40,-40,-50,-50,-40,-40,-30};
    private static final int[][] PST = {null, PAWN_PST, KNIGHT_PST, BISHOP_PST, ROOK_PST, QUEEN_PST, KING_PST};

    private int nodes;

    /** The move to play for {@code side to move}, or null when there is none. */
    public static Move choose(Board b, BotDifficulty d, SplittableRandom rng) {
        List<Move> legal = b.legalMoves();
        if (legal.isEmpty()) return null;
        if (legal.size() == 1) return legal.get(0);
        if (d == BotDifficulty.EASY && rng.nextInt(4) == 0) return legal.get(rng.nextInt(legal.size()));
        int depth = switch (d) { case EASY -> 1; case NORMAL -> 2; case HARD -> 3; };
        ChessBot bot = new ChessBot();
        order(b, legal);
        List<Move> best = new ArrayList<>();
        int bestScore = Integer.MIN_VALUE;
        int alpha = -MATE - 1, beta = MATE + 1;
        for (Move m : legal) {
            int score = -bot.negamax(b.play(m), depth - 1, -beta, -alpha, 1);
            if (score > bestScore) { bestScore = score; best.clear(); best.add(m); }
            else if (score == bestScore) best.add(m);
            alpha = Math.max(alpha, score);
        }
        // EASY breaks ties at random; the stronger levels take the first best move found (deterministic).
        return d == BotDifficulty.EASY ? best.get(rng.nextInt(best.size())) : best.get(0);
    }

    private int negamax(Board b, int depth, int alpha, int beta, int plyFromRoot) {
        nodes++;
        List<Move> legal = b.legalMoves();
        if (legal.isEmpty()) return b.inCheck() ? -MATE + plyFromRoot : 0;
        if (b.insufficientMaterial() || b.halfmove() >= 100) return 0;
        if (depth <= 0 || nodes > NODE_CAP) return evaluate(b);
        order(b, legal);
        int best = -MATE - 1;
        for (Move m : legal) {
            int score = -negamax(b.play(m), depth - 1, -beta, -alpha, plyFromRoot + 1);
            if (score > best) best = score;
            if (score > alpha) alpha = score;
            if (alpha >= beta) break;
        }
        return best;
    }

    /** Captures first, most valuable victim / least valuable attacker; promotions count as big captures. */
    private static void order(Board b, List<Move> moves) {
        moves.sort((x, y) -> Integer.compare(gain(b, y), gain(b, x)));
    }

    private static int gain(Board b, Move m) {
        int g = 0;
        int victim = Math.abs(b.captured(m));
        if (victim != 0) g += 10 * VALUE[victim] - VALUE[Math.abs(b.at(m.from()))];
        if (m.promotion() != 0) g += VALUE[m.promotion()];
        return g;
    }

    /** Material + piece-square score from the side to move's point of view. */
    static int evaluate(Board b) {
        int score = 0;
        for (int i = 0; i < 64; i++) {
            int p = b.at(i);
            if (p == 0) continue;
            int kind = Math.abs(p);
            int pstIndex = p > 0 ? i : (Board.square(Board.file(i), 7 - Board.rank(i)));
            int v = VALUE[kind] + PST[kind][pstIndex];
            score += p > 0 ? v : -v;
        }
        return b.side() == Board.WHITE ? score : -score;
    }

    /** Material balance in pawns from white's point of view (for tests and tie-breaks). */
    public static int material(Board b) {
        int m = 0;
        for (int i = 0; i < 64; i++) { int p = b.at(i); if (p != 0) m += p > 0 ? VALUE[p] : -VALUE[-p]; }
        return m;
    }
}
