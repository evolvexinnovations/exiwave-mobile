package com.exiwave.games.room.engine.chess;

import java.util.SplittableRandom;

/**
 * Position keys for repetition detection: pieces, side to move, castling rights and the en-passant
 * file (only when a capture is actually possible would be stricter; the file is what the rules of
 * threefold repetition compare in practice). The table is fixed, so keys are stable across restarts.
 */
public final class Zobrist {
    private static final long[][] PIECE = new long[13][64];   // index piece + 6
    private static final long[] CASTLING = new long[16];
    private static final long[] EP_FILE = new long[8];
    private static final long SIDE;

    static {
        SplittableRandom r = new SplittableRandom(0x5EEDC4E55L);
        for (long[] row : PIECE) for (int i = 0; i < 64; i++) row[i] = r.nextLong();
        for (int i = 0; i < 16; i++) CASTLING[i] = r.nextLong();
        for (int i = 0; i < 8; i++) EP_FILE[i] = r.nextLong();
        SIDE = r.nextLong();
    }

    private Zobrist() {}

    public static long key(Board b) {
        long k = 0;
        for (int i = 0; i < 64; i++) if (b.sq[i] != 0) k ^= PIECE[b.sq[i] + 6][i];
        k ^= CASTLING[b.castling];
        if (b.ep >= 0) k ^= EP_FILE[Board.file(b.ep)];
        if (b.side == Board.BLACK) k ^= SIDE;
        return k;
    }
}
