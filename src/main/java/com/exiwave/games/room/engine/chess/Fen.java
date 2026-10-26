package com.exiwave.games.room.engine.chess;

/** Forsyth–Edwards notation: the one serialisation of a {@link Board}. */
public final class Fen {
    public static final String START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
    private static final String LETTERS = " pnbrqk";
    private Fen() {}

    /** Lower-case letter of a piece kind (1..6). */
    public static char letter(int kind) { return LETTERS.charAt(kind); }

    /** Letter of a signed piece: upper case white, lower case black. */
    public static char symbol(int piece) {
        char c = letter(Math.abs(piece));
        return piece > 0 ? Character.toUpperCase(c) : c;
    }

    public static int kind(char letter) {
        int k = LETTERS.indexOf(Character.toLowerCase(letter));
        return k <= 0 ? 0 : k;
    }

    public static Board parse(String fen) {
        String[] parts = fen.trim().split("\\s+");
        if (parts.length < 2) throw new IllegalArgumentException("Bad FEN");
        int[] sq = new int[64];
        int rank = 7, file = 0;
        for (char c : parts[0].toCharArray()) {
            if (c == '/') { rank--; file = 0; }
            else if (Character.isDigit(c)) file += c - '0';
            else {
                int k = kind(c);
                if (k == 0 || file > 7 || rank < 0) throw new IllegalArgumentException("Bad FEN");
                sq[Board.square(file, rank)] = Character.isUpperCase(c) ? k : -k;
                file++;
            }
        }
        int side = parts[1].equals("w") ? Board.WHITE : Board.BLACK;
        int castling = 0;
        if (parts.length > 2) for (char c : parts[2].toCharArray()) {
            switch (c) { case 'K' -> castling |= Board.WK; case 'Q' -> castling |= Board.WQ; case 'k' -> castling |= Board.BK; case 'q' -> castling |= Board.BQ; default -> { } }
        }
        int ep = parts.length > 3 && !parts[3].equals("-") ? Board.square(parts[3]) : -1;
        int halfmove = parts.length > 4 ? Integer.parseInt(parts[4]) : 0;
        int fullmove = parts.length > 5 ? Integer.parseInt(parts[5]) : 1;
        return new Board(sq, side, castling, ep, halfmove, fullmove);
    }

    public static String write(Board b) {
        StringBuilder sb = new StringBuilder(80);
        for (int rank = 7; rank >= 0; rank--) {
            int empty = 0;
            for (int file = 0; file < 8; file++) {
                int p = b.sq[Board.square(file, rank)];
                if (p == 0) { empty++; continue; }
                if (empty > 0) { sb.append(empty); empty = 0; }
                sb.append(symbol(p));
            }
            if (empty > 0) sb.append(empty);
            if (rank > 0) sb.append('/');
        }
        sb.append(b.side == Board.WHITE ? " w " : " b ");
        if (b.castling == 0) sb.append('-');
        else {
            if ((b.castling & Board.WK) != 0) sb.append('K');
            if ((b.castling & Board.WQ) != 0) sb.append('Q');
            if ((b.castling & Board.BK) != 0) sb.append('k');
            if ((b.castling & Board.BQ) != 0) sb.append('q');
        }
        sb.append(' ').append(b.ep < 0 ? "-" : Board.name(b.ep));
        sb.append(' ').append(b.halfmove).append(' ').append(b.fullmove);
        return sb.toString();
    }
}
