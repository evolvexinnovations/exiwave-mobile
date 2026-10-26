package com.exiwave.games.room.engine.chess;

import java.util.List;

/** Standard algebraic notation for a move in a given position ("Nf3", "exd5", "O-O", "e8=Q+", "Qxf7#"). */
public final class San {
    private San() {}

    public static String of(Board b, Move m) {
        int piece = b.at(m.from());
        int kind = Math.abs(piece);
        StringBuilder sb = new StringBuilder(8);
        if (b.isCastle(m)) sb.append(m.to() > m.from() ? "O-O" : "O-O-O");
        else {
            boolean capture = b.isCapture(m);
            if (kind == Board.PAWN) {
                if (capture) sb.append((char) ('a' + Board.file(m.from())));
            } else {
                sb.append(Character.toUpperCase(Fen.letter(kind)));
                sb.append(disambiguation(b, m, kind));
            }
            if (capture) sb.append('x');
            sb.append(Board.name(m.to()));
            if (m.promotion() != 0) sb.append('=').append(Character.toUpperCase(Fen.letter(m.promotion())));
        }
        Board next = b.play(m);
        if (next.inCheck()) sb.append(next.legalMoves().isEmpty() ? '#' : '+');
        return sb.toString();
    }

    private static String disambiguation(Board b, Move m, int kind) {
        List<Move> legal = b.legalMoves();
        boolean clash = false, sameFile = false, sameRank = false;
        for (Move o : legal) {
            if (o.to() != m.to() || o.from() == m.from() || Math.abs(b.at(o.from())) != kind) continue;
            clash = true;
            if (Board.file(o.from()) == Board.file(m.from())) sameFile = true;
            if (Board.rank(o.from()) == Board.rank(m.from())) sameRank = true;
        }
        if (!clash) return "";
        if (!sameFile) return String.valueOf((char) ('a' + Board.file(m.from())));
        if (!sameRank) return String.valueOf((char) ('1' + Board.rank(m.from())));
        return Board.name(m.from());
    }
}
