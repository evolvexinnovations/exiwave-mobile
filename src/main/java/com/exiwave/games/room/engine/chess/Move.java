package com.exiwave.games.room.engine.chess;

/** A move by squares; {@code promotion} is the piece kind ({@link Board#QUEEN} …) or 0. */
public record Move(int from, int to, int promotion) {
    /** Coordinate form as the clients send it: "e7e8q". */
    public String uci() { return Board.name(from) + Board.name(to) + (promotion == 0 ? "" : String.valueOf(Fen.letter(promotion))); }
}
