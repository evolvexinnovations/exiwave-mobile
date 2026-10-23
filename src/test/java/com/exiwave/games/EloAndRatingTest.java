package com.exiwave.games;

import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;

class EloAndRatingTest {
    @Test
    void expectedScoreIsSymmetric() {
        assertThat(Elo.expected(1000, 1000)).isEqualTo(0.5);
        assertThat(Elo.expected(1200, 1000) + Elo.expected(1000, 1200)).isCloseTo(1.0, within(1e-9));
        assertThat(Elo.expected(1400, 1000)).isCloseTo(0.909, within(0.001));
    }

    @Test
    void deltaUsesKOf32() {
        assertThat(Elo.delta(1000, 1000, 1.0)).isEqualTo(16);
        assertThat(Elo.delta(1000, 1000, 0.0)).isEqualTo(-16);
        assertThat(Elo.delta(1000, 1000, 0.5)).isZero();
        // underdog wins big, favourite wins little
        assertThat(Elo.delta(1000, 1400, 1.0)).isEqualTo(29);
        assertThat(Elo.delta(1400, 1000, 1.0)).isEqualTo(3);
        assertThat(Elo.delta(1400, 1000, 0.0)).isEqualTo(-29);
    }

    @Test
    void ratingTracksWinsStreaksAndLevel() {
        Instant now = Instant.now();
        GameRating r = new GameRating(UUID.randomUUID(), GameType.RPS, now);
        assertThat(r.getRating()).isEqualTo(1000);
        assertThat(r.getLevel()).isEqualTo(1);
        for (int i = 0; i < 5; i++) assertThat(r.apply(1.0, 1000, now)).isPositive();
        assertThat(r.getWins()).isEqualTo(5);
        assertThat(r.getStreak()).isEqualTo(5);
        assertThat(r.getBestStreak()).isEqualTo(5);
        assertThat(r.getLevel()).isEqualTo(2);
        assertThat(r.getRating()).isGreaterThan(1000);
        r.apply(0.0, 1000, now);
        assertThat(r.getLosses()).isEqualTo(1);
        assertThat(r.getStreak()).isZero();
        assertThat(r.getBestStreak()).isEqualTo(5);
        r.apply(0.5, 1000, now);
        assertThat(r.getDraws()).isEqualTo(1);
        assertThat(r.getStreak()).isZero();
        r.apply(1.0, 1000, now);
        assertThat(r.getStreak()).isEqualTo(1);
    }

    @Test
    void levelIsOnePlusWinsOverFiveCappedAtFifty() {
        assertThat(GameRating.levelFor(0)).isEqualTo(1);
        assertThat(GameRating.levelFor(4)).isEqualTo(1);
        assertThat(GameRating.levelFor(5)).isEqualTo(2);
        assertThat(GameRating.levelFor(49)).isEqualTo(10);
        assertThat(GameRating.levelFor(245)).isEqualTo(50);
        assertThat(GameRating.levelFor(10_000)).isEqualTo(50);
    }

    @Test
    void zeroSumBetweenEqualPlayers() {
        Instant now = Instant.now();
        GameRating a = new GameRating(UUID.randomUUID(), GameType.QUIZ, now);
        GameRating b = new GameRating(UUID.randomUUID(), GameType.QUIZ, now);
        int da = a.apply(1.0, b.getRating(), now);
        int db = b.apply(0.0, 1000, now);
        assertThat(da + db).isZero();
        assertThat(a.getRating() + b.getRating()).isEqualTo(2000);
    }
}
