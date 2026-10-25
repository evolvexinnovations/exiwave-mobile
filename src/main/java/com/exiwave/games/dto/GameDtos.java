package com.exiwave.games.dto;

import jakarta.validation.constraints.*;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public final class GameDtos {
    private GameDtos() {}

    public record CreateChallenge(@NotNull UUID opponentId, @NotBlank @Pattern(regexp = "TICTACTOE|RPS|QUIZ|LUDO|BLITZ") String game, @Min(1) @Max(5) Integer bestOf) {}

    /** Engine-specific move, as a JSON object string (e.g. {"cell":4}, {"hand":"rock"}, {"question":0,"pick":2,"ms":1800}). */
    public record MoveRequest(@NotBlank @Size(max = 2000) String payload) {}

    public record RatingView(UUID userId, String game, int rating, int wins, int losses, int draws, int streak, int bestStreak, int level, String tier) {}

    public record ChallengeView(UUID id, String game, UUID challengerId, UUID opponentId, String state, int bestOf, int level,
                                Instant createdAt, Instant expiresAt, Instant finishedAt, UUID winnerId,
                                int scoreChallenger, int scoreOpponent, Integer ratingDeltaChallenger, Integer ratingDeltaOpponent,
                                /** Engine state as seen by the caller (opponent secrets masked); null while PENDING. */
                                Object matchState,
                                /** True when the caller can act right now. */
                                boolean myTurn,
                                /** The caller's rating for this game after the match (FINISHED only). */
                                RatingView myRating) {}

    public record LeaderboardEntry(int rank, UUID userId, String displayName, Instant avatarUpdatedAt, int rating, int wins, int losses, int streak, int level, String tier, boolean me) {}

    public record Leaderboard(String game, List<LeaderboardEntry> entries, LeaderboardEntry mine) {}
}
