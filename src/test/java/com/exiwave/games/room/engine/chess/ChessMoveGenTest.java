package com.exiwave.games.room.engine.chess;

import org.junit.jupiter.api.Test;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

class ChessMoveGenTest {
    static long perft(Board b, int depth) {
        if (depth == 0) return 1;
        long n = 0;
        for (Move m : b.legalMoves()) n += perft(b.play(m), depth - 1);
        return n;
    }

    private static List<String> uci(Board b) { return b.legalMoves().stream().map(Move::uci).toList(); }

    @Test
    void perftFromTheStartPosition() {
        Board b = Board.initial();
        assertThat(perft(b, 1)).isEqualTo(20);
        assertThat(perft(b, 2)).isEqualTo(400);
        assertThat(perft(b, 3)).isEqualTo(8902);
    }

    @Test
    void perftOfTheKiwipetePosition() {
        // Classic position with castling, en passant, promotions and checks (perft 1 = 48, 2 = 2039).
        Board b = Fen.parse("r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1");
        assertThat(perft(b, 1)).isEqualTo(48);
        assertThat(perft(b, 2)).isEqualTo(2039);
    }

    @Test
    void fenRoundTrips() {
        String fen = "r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1";
        assertThat(Fen.write(Fen.parse(fen))).isEqualTo(fen);
        assertThat(Fen.write(Board.initial())).isEqualTo(Fen.START);
        Board afterE4 = Board.initial().play(new Move(Board.square("e2"), Board.square("e4"), 0));
        assertThat(Fen.write(afterE4)).isEqualTo("rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1");
    }

    @Test
    void castlingBothSidesAndItsRestrictions() {
        Board b = Fen.parse("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1");
        assertThat(uci(b)).contains("e1g1", "e1c1");
        Board castled = b.play(new Move(Board.square("e1"), Board.square("g1"), 0));
        assertThat(castled.at(Board.square("g1"))).isEqualTo(Board.KING);
        assertThat(castled.at(Board.square("f1"))).isEqualTo(Board.ROOK);
        assertThat(castled.at(Board.square("h1"))).isZero();
        assertThat(castled.castling() & (Board.WK | Board.WQ)).isZero();
        assertThat(San.of(b, new Move(Board.square("e1"), Board.square("c1"), 0))).isEqualTo("O-O-O");
        // through check: a black rook on f8 covers f1
        Board attacked = Fen.parse("5r2/8/8/8/8/8/8/R3K2R w KQ - 0 1");
        assertThat(uci(attacked)).doesNotContain("e1g1").contains("e1c1");
        // in check: no castling at all
        Board inCheck = Fen.parse("4r3/8/8/8/8/8/8/R3K2R w KQ - 0 1");
        assertThat(uci(inCheck)).doesNotContain("e1g1", "e1c1");
        // moving the rook loses that side's right
        Board rookMoved = b.play(new Move(Board.square("h1"), Board.square("h2"), 0)).play(new Move(Board.square("a8"), Board.square("a7"), 0));
        assertThat(uci(rookMoved)).doesNotContain("e1g1").contains("e1c1");
        // blocked
        assertThat(uci(Fen.parse("4k3/8/8/8/8/8/8/R3KB1R w KQ - 0 1"))).doesNotContain("e1g1").contains("e1c1");
    }

    @Test
    void enPassantOnlyRightAfterTheDoublePush() {
        Board b = Fen.parse("4k3/3p4/8/4P3/8/8/8/4K3 b - - 0 1");
        Board pushed = b.play(new Move(Board.square("d7"), Board.square("d5"), 0));
        assertThat(pushed.ep()).isEqualTo(Board.square("d6"));
        Move ep = pushed.find(Board.square("e5"), Board.square("d6"), 0);
        assertThat(ep).isNotNull();
        assertThat(pushed.isCapture(ep)).isTrue();
        assertThat(San.of(pushed, ep)).isEqualTo("exd6");
        Board after = pushed.play(ep);
        assertThat(after.at(Board.square("d5"))).isZero();
        assertThat(after.at(Board.square("d6"))).isEqualTo(Board.PAWN);
        // a tempo later the right is gone
        Board waited = pushed.play(new Move(Board.square("e1"), Board.square("e2"), 0)).play(new Move(Board.square("e8"), Board.square("e7"), 0));
        assertThat(waited.find(Board.square("e5"), Board.square("d6"), 0)).isNull();
    }

    @Test
    void promotionOffersFourPiecesAndDefaultsToQueen() {
        Board b = Fen.parse("8/4P3/8/8/8/8/8/k6K w - - 0 1");
        assertThat(uci(b)).contains("e7e8q", "e7e8r", "e7e8b", "e7e8n");
        Move m = b.find(Board.square("e7"), Board.square("e8"), 0);
        assertThat(m.promotion()).isEqualTo(Board.QUEEN);
        assertThat(San.of(b, m)).isEqualTo("e8=Q");
        assertThat(b.play(m).at(Board.square("e8"))).isEqualTo(Board.QUEEN);
        Move knight = b.find(Board.square("e7"), Board.square("e8"), Board.KNIGHT);
        assertThat(b.play(knight).at(Board.square("e8"))).isEqualTo(Board.KNIGHT);
        // capturing promotion
        Board cap = Fen.parse("3r4/4P3/8/8/8/8/8/k6K w - - 0 1");
        assertThat(San.of(cap, cap.find(Board.square("e7"), Board.square("d8"), Board.QUEEN))).isEqualTo("exd8=Q");
    }

    @Test
    void pinnedPiecesCannotExposeTheKing() {
        Board b = Fen.parse("4k3/8/8/8/8/8/8/4KN1r w - - 0 1");
        assertThat(uci(b)).noneMatch(m -> m.startsWith("f1"));
        assertThat(b.inCheck()).isFalse();
    }

    @Test
    void foolsMateIsCheckmateAndSanMarksIt() {
        Board b = Board.initial();
        b = b.play(b.find(Board.square("f2"), Board.square("f3"), 0));
        b = b.play(b.find(Board.square("e7"), Board.square("e5"), 0));
        b = b.play(b.find(Board.square("g2"), Board.square("g4"), 0));
        Move mate = b.find(Board.square("d8"), Board.square("h4"), 0);
        assertThat(San.of(b, mate)).isEqualTo("Qh4#");
        Board end = b.play(mate);
        assertThat(end.inCheck()).isTrue();
        assertThat(end.legalMoves()).isEmpty();
    }

    @Test
    void stalemateHasNoMovesAndNoCheck() {
        Board b = Fen.parse("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1");
        assertThat(b.inCheck()).isFalse();
        assertThat(b.legalMoves()).isEmpty();
    }

    @Test
    void positionKeysRepeatForTheSamePositionAndDifferForRightsOrSide() {
        Board b = Board.initial();
        long start = Zobrist.key(b);
        Board back = b.play(b.find(Board.square("g1"), Board.square("f3"), 0));
        back = back.play(back.find(Board.square("g8"), Board.square("f6"), 0));
        back = back.play(back.find(Board.square("f3"), Board.square("g1"), 0));
        back = back.play(back.find(Board.square("f6"), Board.square("g8"), 0));
        assertThat(Zobrist.key(back)).isEqualTo(start);
        assertThat(Zobrist.key(b.play(b.find(Board.square("g1"), Board.square("f3"), 0)))).isNotEqualTo(start);
        assertThat(Zobrist.key(Fen.parse("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w Qkq - 0 1"))).isNotEqualTo(start);
    }

    @Test
    void sanDisambiguatesAndMarksChecks() {
        Board rooks = Fen.parse("4k3/8/8/8/8/8/4K3/R4R2 w - - 0 1");
        assertThat(San.of(rooks, rooks.find(Board.square("a1"), Board.square("d1"), 0))).isEqualTo("Rad1");
        Board knights = Fen.parse("4k3/8/8/8/8/8/8/2N1K1N1 w - - 0 1");
        assertThat(San.of(knights, knights.find(Board.square("g1"), Board.square("e2"), 0))).isEqualTo("Nge2");
        Board check = Fen.parse("4k3/8/8/8/8/8/8/4KR2 w - - 0 1");
        assertThat(San.of(check, check.find(Board.square("f1"), Board.square("f8"), 0))).isEqualTo("Rf8+");
    }

    @Test
    void insufficientMaterialCases() {
        assertThat(Fen.parse("4k3/8/8/8/8/8/8/4K3 w - - 0 1").insufficientMaterial()).isTrue();
        assertThat(Fen.parse("4k3/8/8/8/8/8/8/4KB2 w - - 0 1").insufficientMaterial()).isTrue();
        assertThat(Fen.parse("4k3/8/8/8/8/8/8/4KN2 w - - 0 1").insufficientMaterial()).isTrue();
        assertThat(Fen.parse("2b1k3/8/8/8/8/8/8/4KB2 w - - 0 1").insufficientMaterial()).isTrue();    // both bishops on light squares
        assertThat(Fen.parse("3bk3/8/8/8/8/8/8/4KB2 w - - 0 1").insufficientMaterial()).isFalse();   // opposite colours
        assertThat(Fen.parse("4k3/8/8/8/8/8/8/4KR2 w - - 0 1").insufficientMaterial()).isFalse();
        assertThat(Fen.parse("4k3/8/8/8/8/8/4P3/4K3 w - - 0 1").insufficientMaterial()).isFalse();
    }
}
