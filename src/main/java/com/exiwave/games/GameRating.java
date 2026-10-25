package com.exiwave.games;

import jakarta.persistence.*;

import java.io.Serializable;
import java.time.Instant;
import java.util.Objects;
import java.util.UUID;

/** Per-user, per-game competitive record. Rating is ELO (start 1000, K=32); level = 1 + wins/5 capped at 50. */
@Entity
@Table(name = "game_rating")
@IdClass(GameRating.Key.class)
public class GameRating {
    public static final int START_RATING = 1000;
    public static final int MAX_LEVEL = 50;
    public static final int WINS_PER_LEVEL = 5;

    @Id @Column(name = "user_id") private UUID userId;
    @Id @Enumerated(EnumType.STRING) @Column(length = 16) private GameType game;
    @Column(nullable = false) private int rating = START_RATING;
    @Column(nullable = false) private int wins;
    @Column(nullable = false) private int losses;
    @Column(nullable = false) private int draws;
    @Column(nullable = false) private int streak;
    @Column(name = "best_streak", nullable = false) private int bestStreak;
    @Column(nullable = false) private int level = 1;
    @Column(name = "updated_at", nullable = false) private Instant updatedAt;

    protected GameRating() {}
    public GameRating(UUID userId, GameType game, Instant now) { this.userId = userId; this.game = game; this.updatedAt = now; }

    public UUID getUserId() { return userId; }
    public GameType getGame() { return game; }
    public int getRating() { return rating; }
    public int getWins() { return wins; }
    public int getLosses() { return losses; }
    public int getDraws() { return draws; }
    public int getStreak() { return streak; }
    public int getBestStreak() { return bestStreak; }
    public int getLevel() { return level; }
    public int getGames() { return wins + losses + draws; }

    /** Applies one result. {@code outcome} is 1 (win), 0 (loss) or 0.5 (draw); returns the rating delta. */
    public int apply(double outcome, int opponentRating, Instant now) {
        return record(Elo.delta(rating, opponentRating, outcome), outcome, now);
    }

    /** Applies a pre-computed rating {@code delta} (multiplayer rooms) and books the result like {@link #apply}. */
    public int record(int delta, double outcome, Instant now) {
        rating += delta;
        if (outcome > 0.75) { wins++; streak = Math.max(streak, 0) + 1; bestStreak = Math.max(bestStreak, streak); }
        else if (outcome < 0.25) { losses++; streak = 0; }
        else { draws++; }
        level = levelFor(wins);
        updatedAt = now;
        return delta;
    }

    public static int levelFor(int wins) { return Math.min(MAX_LEVEL, 1 + wins / WINS_PER_LEVEL); }

    public static class Key implements Serializable {
        private UUID userId;
        private GameType game;
        public Key() {}
        public Key(UUID userId, GameType game) { this.userId = userId; this.game = game; }
        @Override public boolean equals(Object o) { return o instanceof Key k && Objects.equals(userId, k.userId) && game == k.game; }
        @Override public int hashCode() { return Objects.hash(userId, game); }
    }
}
