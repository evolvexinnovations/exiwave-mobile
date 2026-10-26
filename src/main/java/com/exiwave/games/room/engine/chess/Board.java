package com.exiwave.games.room.engine.chess;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/**
 * A chess position: 64 squares (a1 = 0 … h8 = 63, index = rank * 8 + file), white pieces positive,
 * black negative ({@link #PAWN} … {@link #KING}), side to move, castling rights, en-passant square and
 * the half-move / full-move counters. Immutable in spirit: {@link #play} returns a new board (copy-make),
 * which keeps the generator and the bot simple and safe; a board is small enough for that to be cheap.
 * <p>Move generation is pseudo-legal plus a king-safety filter ({@link #legalMoves}); castling, en passant,
 * promotion and the fifty-move counter are handled here, repetition and clocks by {@link ChessEngine}.
 */
public final class Board {
    public static final int PAWN = 1, KNIGHT = 2, BISHOP = 3, ROOK = 4, QUEEN = 5, KING = 6;
    public static final int WHITE = 1, BLACK = -1;
    /** Castling-right bits. */
    public static final int WK = 1, WQ = 2, BK = 4, BQ = 8;
    private static final int[] KNIGHT_D = {-17, -15, -10, -6, 6, 10, 15, 17};
    private static final int[] KING_D = {-9, -8, -7, -1, 1, 7, 8, 9};
    private static final int[] BISHOP_D = {-9, -7, 7, 9};
    private static final int[] ROOK_D = {-8, -1, 1, 8};

    final int[] sq;
    final int side;
    final int castling;
    final int ep;           // en-passant target square or -1
    final int halfmove;
    final int fullmove;

    Board(int[] sq, int side, int castling, int ep, int halfmove, int fullmove) {
        this.sq = sq; this.side = side; this.castling = castling; this.ep = ep; this.halfmove = halfmove; this.fullmove = fullmove;
    }

    public static Board initial() { return Fen.parse(Fen.START); }

    public int side() { return side; }
    public int castling() { return castling; }
    public int ep() { return ep; }
    public int halfmove() { return halfmove; }
    public int fullmove() { return fullmove; }
    public int at(int square) { return sq[square]; }

    // ------------------------------------------------------------------ squares

    public static int square(int file, int rank) { return rank * 8 + file; }
    public static int file(int square) { return square & 7; }
    public static int rank(int square) { return square >> 3; }
    public static String name(int square) { return "" + (char) ('a' + file(square)) + (char) ('1' + rank(square)); }

    /** "e4" → 28; -1 when malformed. */
    public static int square(String name) {
        if (name == null || name.length() != 2) return -1;
        int f = name.charAt(0) - 'a', r = name.charAt(1) - '1';
        return f < 0 || f > 7 || r < 0 || r > 7 ? -1 : square(f, r);
    }

    private static boolean onBoard(int from, int to, int maxFileStep) {
        return to >= 0 && to < 64 && Math.abs(file(from) - file(to)) <= maxFileStep;
    }

    // ------------------------------------------------------------------ attacks

    public int king(int colour) {
        for (int i = 0; i < 64; i++) if (sq[i] == KING * colour) return i;
        return -1;
    }

    /** Whether {@code by} attacks {@code square}. */
    public boolean attacked(int square, int by) {
        // pawns: a white pawn on square-7/-9 attacks upwards
        int pr = by == WHITE ? -8 : 8;
        for (int d : new int[]{pr - 1, pr + 1}) {
            int from = square + d;
            if (onBoard(square, from, 1) && sq[from] == PAWN * by) return true;
        }
        for (int d : KNIGHT_D) {
            int from = square + d;
            if (onBoard(square, from, 2) && sq[from] == KNIGHT * by) return true;
        }
        for (int d : KING_D) {
            int from = square + d;
            if (onBoard(square, from, 1) && sq[from] == KING * by) return true;
        }
        if (slider(square, by, BISHOP_D, BISHOP)) return true;
        return slider(square, by, ROOK_D, ROOK);
    }

    private boolean slider(int square, int by, int[] dirs, int piece) {
        for (int d : dirs) {
            int prev = square, to = square + d;
            while (onBoard(prev, to, 1)) {
                int p = sq[to];
                if (p != 0) {
                    if (p == piece * by || p == QUEEN * by) return true;
                    break;
                }
                prev = to; to += d;
            }
        }
        return false;
    }

    public boolean inCheck() { return attacked(king(side), -side); }

    // ------------------------------------------------------------------ generation

    /** All legal moves for the side to move. Promotions appear once per piece (N, B, R, Q). */
    public List<Move> legalMoves() {
        List<Move> out = new ArrayList<>(40);
        for (Move m : pseudoMoves()) {
            Board next = play(m);
            if (!next.attacked(next.king(side), -side)) out.add(m);
        }
        return out;
    }

    List<Move> pseudoMoves() {
        List<Move> out = new ArrayList<>(48);
        for (int from = 0; from < 64; from++) {
            int p = sq[from] * side;
            if (p <= 0) continue;
            switch (p) {
                case PAWN -> pawnMoves(from, out);
                case KNIGHT -> steps(from, KNIGHT_D, 2, out);
                case KING -> { steps(from, KING_D, 1, out); castles(from, out); }
                case BISHOP -> slides(from, BISHOP_D, out);
                case ROOK -> slides(from, ROOK_D, out);
                default -> { slides(from, BISHOP_D, out); slides(from, ROOK_D, out); }
            }
        }
        return out;
    }

    private void pawnMoves(int from, List<Move> out) {
        int fwd = side == WHITE ? 8 : -8;
        int startRank = side == WHITE ? 1 : 6, promoRank = side == WHITE ? 7 : 0;
        int one = from + fwd;
        if (one >= 0 && one < 64 && sq[one] == 0) {
            pawnTarget(from, one, promoRank, out);
            int two = one + fwd;
            if (rank(from) == startRank && sq[two] == 0) out.add(new Move(from, two, 0));
        }
        for (int d : new int[]{fwd - 1, fwd + 1}) {
            int to = from + d;
            if (!onBoard(from, to, 1)) continue;
            if (sq[to] * side < 0 || to == ep) pawnTarget(from, to, promoRank, out);
        }
    }

    private static void pawnTarget(int from, int to, int promoRank, List<Move> out) {
        if (rank(to) == promoRank) { for (int p : new int[]{QUEEN, ROOK, BISHOP, KNIGHT}) out.add(new Move(from, to, p)); }
        else out.add(new Move(from, to, 0));
    }

    private void steps(int from, int[] dirs, int maxFileStep, List<Move> out) {
        for (int d : dirs) {
            int to = from + d;
            if (onBoard(from, to, maxFileStep) && sq[to] * side <= 0) out.add(new Move(from, to, 0));
        }
    }

    private void slides(int from, int[] dirs, List<Move> out) {
        for (int d : dirs) {
            int prev = from, to = from + d;
            while (onBoard(prev, to, 1)) {
                int p = sq[to] * side;
                if (p > 0) break;
                out.add(new Move(from, to, 0));
                if (p < 0) break;
                prev = to; to += d;
            }
        }
    }

    private void castles(int from, List<Move> out) {
        int home = side == WHITE ? 4 : 60;
        if (from != home || attacked(home, -side)) return;
        int kBit = side == WHITE ? WK : BK, qBit = side == WHITE ? WQ : BQ;
        if ((castling & kBit) != 0 && sq[home + 1] == 0 && sq[home + 2] == 0 && sq[home + 3] == ROOK * side
                && !attacked(home + 1, -side) && !attacked(home + 2, -side)) out.add(new Move(home, home + 2, 0));
        if ((castling & qBit) != 0 && sq[home - 1] == 0 && sq[home - 2] == 0 && sq[home - 3] == 0 && sq[home - 4] == ROOK * side
                && !attacked(home - 1, -side) && !attacked(home - 2, -side)) out.add(new Move(home, home - 2, 0));
    }

    // ------------------------------------------------------------------ playing

    public boolean isCapture(Move m) { return sq[m.to()] != 0 || (Math.abs(sq[m.from()]) == PAWN && m.to() == ep); }
    public boolean isCastle(Move m) { return Math.abs(sq[m.from()]) == KING && Math.abs(file(m.from()) - file(m.to())) == 2; }

    /** The captured piece (signed) of {@code m}, 0 when none; en passant yields the pawn behind the target. */
    public int captured(Move m) {
        if (sq[m.to()] != 0) return sq[m.to()];
        if (Math.abs(sq[m.from()]) == PAWN && m.to() == ep) return -side * PAWN;
        return 0;
    }

    /** Plays a (pseudo-)legal move and returns the resulting position. */
    public Board play(Move m) {
        int[] n = Arrays.copyOf(sq, 64);
        int piece = n[m.from()];
        int kind = Math.abs(piece);
        boolean capture = n[m.to()] != 0;
        int newEp = -1;
        n[m.from()] = 0;
        if (kind == PAWN) {
            if (m.to() == ep) { n[m.to() - 8 * side] = 0; capture = true; }
            if (Math.abs(m.to() - m.from()) == 16) newEp = m.from() + 8 * side;
            n[m.to()] = m.promotion() != 0 ? m.promotion() * side : piece;
        } else {
            n[m.to()] = piece;
            if (kind == KING && Math.abs(file(m.from()) - file(m.to())) == 2) {
                boolean kingSide = m.to() > m.from();
                int rookFrom = kingSide ? m.from() + 3 : m.from() - 4, rookTo = kingSide ? m.from() + 1 : m.from() - 1;
                n[rookTo] = n[rookFrom];
                n[rookFrom] = 0;
            }
        }
        int c = castling;
        if (kind == KING) c &= side == WHITE ? ~(WK | WQ) : ~(BK | BQ);
        c &= ~rookRight(m.from()) & ~rookRight(m.to());
        int hm = kind == PAWN || capture ? 0 : halfmove + 1;
        return new Board(n, -side, c, newEp, hm, side == BLACK ? fullmove + 1 : fullmove);
    }

    private static int rookRight(int square) {
        return switch (square) { case 0 -> WQ; case 7 -> WK; case 56 -> BQ; case 63 -> BK; default -> 0; };
    }

    /** The legal move matching from/to (+ promotion piece, QUEEN when a promotion was not named), or null. */
    public Move find(int from, int to, int promotion) {
        for (Move m : legalMoves()) {
            if (m.from() != from || m.to() != to) continue;
            if (m.promotion() == 0 || m.promotion() == (promotion == 0 ? QUEEN : promotion)) return m;
        }
        return null;
    }

    // ------------------------------------------------------------------ material

    /** Neither side can mate: K v K, K+minor v K, K+B v K+B with same-coloured bishops. */
    public boolean insufficientMaterial() {
        int minorsW = 0, minorsB = 0, bishopsOnLight = 0, bishopsOnDark = 0;
        for (int i = 0; i < 64; i++) {
            int p = sq[i];
            if (p == 0) continue;
            switch (Math.abs(p)) {
                case KING -> { }
                case KNIGHT -> { if (p > 0) minorsW++; else minorsB++; }
                case BISHOP -> {
                    if (p > 0) minorsW++; else minorsB++;
                    if (((file(i) + rank(i)) & 1) == 0) bishopsOnDark++; else bishopsOnLight++;
                }
                default -> { return false; }
            }
        }
        if (minorsW + minorsB <= 1) return true;
        // only bishops, all on one colour (any number per side)
        boolean onlyBishops = minorsW + minorsB == bishopsOnLight + bishopsOnDark;
        return onlyBishops && (bishopsOnLight == 0 || bishopsOnDark == 0);
    }

    /** Whether {@code colour} has any piece besides the king that could, in principle, give mate (used for timeouts). */
    public boolean canMate(int colour) {
        int minors = 0;
        for (int p : sq) {
            if (p * colour <= 0) continue;
            switch (p * colour) {
                case PAWN, ROOK, QUEEN -> { return true; }
                case KNIGHT, BISHOP -> minors++;
                default -> { }
            }
        }
        return minors >= 2;
    }
}
