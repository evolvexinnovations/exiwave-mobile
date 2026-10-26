package com.exiwave.games.room.engine.chess;

import com.exiwave.games.room.engine.BotDifficulty;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.SplittableRandom;

import static org.assertj.core.api.Assertions.assertThat;

class ChessBotTest {
    @Test
    void hardFindsMateInOne() {
        // Scholar's mate: Qxf7#
        Board b = Fen.parse("r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4");
        Move m = ChessBot.choose(b, BotDifficulty.HARD, new SplittableRandom(1));
        assertThat(m.uci()).isEqualTo("h5f7");
        // back-rank mate with a rook, black to move
        Board back = Fen.parse("r5k1/5ppp/8/8/8/8/5PPP/6K1 b - - 0 1");
        assertThat(ChessBot.choose(back, BotDifficulty.NORMAL, new SplittableRandom(1)).uci()).isEqualTo("a8a1");
        assertThat(San.of(back, ChessBot.choose(back, BotDifficulty.HARD, new SplittableRandom(1)))).isEqualTo("Ra1#");
    }

    @Test
    void hardAvoidsHangingTheQueenAndTakesFreeMaterial() {
        Board free = Fen.parse("4k3/8/8/3q4/8/8/8/3RK3 w - - 0 1");
        assertThat(ChessBot.choose(free, BotDifficulty.HARD, new SplittableRandom(1)).uci()).isEqualTo("d1d5");
        // a knight fork of king and rook wins the rook two plies later: HARD (depth 3) sees it
        Board fork = Fen.parse("r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1");
        assertThat(ChessBot.choose(fork, BotDifficulty.HARD, new SplittableRandom(1)).uci()).isEqualTo("b5c7");
    }

    @Test
    void everyDifficultyPlaysOnlyLegalMovesOverManyRandomGames() {
        for (int seed = 0; seed < 200; seed++) {
            SplittableRandom rng = new SplittableRandom(seed);
            BotDifficulty d = BotDifficulty.values()[seed % 3];
            Board b = Board.initial();
            int plies = 0;
            while (plies++ < 60) {
                List<Move> legal = b.legalMoves();
                if (legal.isEmpty() || b.insufficientMaterial() || b.halfmove() >= 100) break;
                Move m = plies % 2 == 1 ? ChessBot.choose(b, d, rng) : legal.get(rng.nextInt(legal.size()));
                assertThat(legal).as("seed %s ply %s", seed, plies).contains(m);
                b = b.play(m);
            }
        }
    }

    @Test
    void hardAnswersQuicklyEvenFromABusyMiddlegame() {
        Board b = Fen.parse("r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1");
        ChessBot.choose(b, BotDifficulty.HARD, new SplittableRandom(1));                 // warm-up
        long start = System.nanoTime();
        Move m = ChessBot.choose(b, BotDifficulty.HARD, new SplittableRandom(1));
        long ms = (System.nanoTime() - start) / 1_000_000;
        assertThat(m).isNotNull();
        assertThat(ms).as("HARD move time").isLessThan(1_500);
    }

    @Test
    void easyIsRandomisedButDeterministicPerSeedAndStrongerLevelsAreDeterministic() {
        Board b = Board.initial();
        assertThat(ChessBot.choose(b, BotDifficulty.EASY, new SplittableRandom(3))).isEqualTo(ChessBot.choose(b, BotDifficulty.EASY, new SplittableRandom(3)));
        assertThat(ChessBot.choose(b, BotDifficulty.HARD, new SplittableRandom(1))).isEqualTo(ChessBot.choose(b, BotDifficulty.HARD, new SplittableRandom(99)));
        boolean varied = false;
        Move first = ChessBot.choose(b, BotDifficulty.EASY, new SplittableRandom(0));
        for (int s = 1; s < 30 && !varied; s++) varied = !ChessBot.choose(b, BotDifficulty.EASY, new SplittableRandom(s)).equals(first);
        assertThat(varied).isTrue();
    }
}
