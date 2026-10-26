package com.exiwave.games.room;

import com.exiwave.games.GameType;
import org.junit.jupiter.api.Test;

import java.util.LinkedHashMap;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;

class MultiplayerEloTest {
    @Test
    void kFactorDependsOnTheGame() {
        assertThat(MultiplayerElo.kFor(GameType.LUDO)).isEqualTo(24);
        assertThat(MultiplayerElo.kFor(GameType.BLITZ)).isEqualTo(32);
        assertThat(MultiplayerElo.kFor(GameType.CHESS)).isEqualTo(32);
        assertThat(MultiplayerElo.kFor(GameType.SUDOKU)).isEqualTo(24);
    }

    @Test
    void aDrawBetweenTwoPlayersIsHalfAPointEach() {
        assertThat(MultiplayerElo.deltas(32, Map.of(0, 1000, 1, 1000), Map.of(0, 1, 1, 1))).containsEntry(0, 0).containsEntry(1, 0);
        Map<Integer, Integer> d = MultiplayerElo.deltas(32, Map.of(0, 1200, 1, 1000), Map.of(0, 1, 1, 1));
        assertThat(d.get(0)).isNegative();
        assertThat(d.get(1)).isPositive();
    }

    @Test
    void outcomeIsLinearInPlace() {
        assertThat(MultiplayerElo.outcome(1, 2)).isEqualTo(1.0);
        assertThat(MultiplayerElo.outcome(2, 2)).isEqualTo(0.0);
        assertThat(MultiplayerElo.outcome(1, 4)).isEqualTo(1.0);
        assertThat(MultiplayerElo.outcome(2, 4)).isCloseTo(2.0 / 3, within(1e-9));
        assertThat(MultiplayerElo.outcome(3, 4)).isCloseTo(1.0 / 3, within(1e-9));
        assertThat(MultiplayerElo.outcome(4, 4)).isEqualTo(0.0);
        assertThat(MultiplayerElo.outcome(1, 1)).isEqualTo(1.0);
    }

    @Test
    void twoEqualPlayersSwapHalfK() {
        Map<Integer, Integer> ratings = Map.of(0, 1000, 1, 1000);
        Map<Integer, Integer> ranks = Map.of(0, 1, 1, 2);
        assertThat(MultiplayerElo.deltas(MultiplayerElo.K_LUDO, ratings, ranks)).containsEntry(0, 12).containsEntry(1, -12);
        assertThat(MultiplayerElo.deltas(MultiplayerElo.K_BLITZ, ratings, ranks)).containsEntry(0, 16).containsEntry(1, -16);
    }

    @Test
    void fourEqualPlayersAreZeroSumAndOrderedByPlace() {
        Map<Integer, Integer> ratings = new LinkedHashMap<>();
        Map<Integer, Integer> ranks = new LinkedHashMap<>();
        for (int s = 0; s < 4; s++) { ratings.put(s, 1000); ranks.put(s, s + 1); }
        Map<Integer, Integer> d = MultiplayerElo.deltas(24, ratings, ranks);
        assertThat(d).containsEntry(0, 12).containsEntry(1, 4).containsEntry(2, -4).containsEntry(3, -12);
        assertThat(d.values().stream().mapToInt(Integer::intValue).sum()).isZero();
    }

    @Test
    void underdogWinningATableGainsMoreThanTheFavourite() {
        Map<Integer, Integer> ratings = Map.of(0, 1000, 1, 1400, 2, 1400);
        assertThat(MultiplayerElo.deltas(32, ratings, Map.of(0, 1, 1, 2, 2, 3)).get(0)).isGreaterThan(25);
        assertThat(MultiplayerElo.deltas(32, ratings, Map.of(1, 1, 0, 2, 2, 3)).get(1)).isLessThan(10);
        // team-mates sharing first place both score a full win
        Map<Integer, Integer> team = MultiplayerElo.deltas(24, Map.of(0, 1000, 1, 1000, 2, 1000, 3, 1000), Map.of(0, 1, 2, 1, 1, 2, 3, 2));
        assertThat(team.get(0)).isEqualTo(12);
        assertThat(team.get(2)).isEqualTo(12);
        assertThat(team.get(1)).isEqualTo(-12);
    }
}
