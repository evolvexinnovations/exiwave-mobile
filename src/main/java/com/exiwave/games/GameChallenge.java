package com.exiwave.games;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "game_challenge")
public class GameChallenge {
    @Id private UUID id;
    @Enumerated(EnumType.STRING) @Column(nullable = false, length = 16) private GameType game;
    @Column(name = "challenger_id", nullable = false) private UUID challengerId;
    @Column(name = "opponent_id", nullable = false) private UUID opponentId;
    @Enumerated(EnumType.STRING) @Column(nullable = false, length = 16) private ChallengeState state;
    @Column(name = "best_of", nullable = false) private int bestOf;
    @Column(nullable = false) private int level;
    @Column(name = "created_at", nullable = false) private Instant createdAt;
    @Column(name = "expires_at", nullable = false) private Instant expiresAt;
    @Column(name = "finished_at") private Instant finishedAt;
    @Column(name = "winner_id") private UUID winnerId;
    @Column(name = "score_challenger", nullable = false) private int scoreChallenger;
    @Column(name = "score_opponent", nullable = false) private int scoreOpponent;
    @Column(name = "rating_delta_challenger") private Integer ratingDeltaChallenger;
    @Column(name = "rating_delta_opponent") private Integer ratingDeltaOpponent;
    @Column(name = "moves_json", columnDefinition = "text") private String movesJson;
    @Version private long version;

    protected GameChallenge() {}

    public GameChallenge(GameType game, UUID challengerId, UUID opponentId, int bestOf, int level, Instant now, Instant expiresAt) {
        this.id = UUID.randomUUID();
        this.game = game;
        this.challengerId = challengerId;
        this.opponentId = opponentId;
        this.state = ChallengeState.PENDING;
        this.bestOf = bestOf;
        this.level = level;
        this.createdAt = now;
        this.expiresAt = expiresAt;
    }

    public UUID getId() { return id; }
    public GameType getGame() { return game; }
    public UUID getChallengerId() { return challengerId; }
    public UUID getOpponentId() { return opponentId; }
    public ChallengeState getState() { return state; }
    public int getBestOf() { return bestOf; }
    public int getLevel() { return level; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getExpiresAt() { return expiresAt; }
    public Instant getFinishedAt() { return finishedAt; }
    public UUID getWinnerId() { return winnerId; }
    public int getScoreChallenger() { return scoreChallenger; }
    public int getScoreOpponent() { return scoreOpponent; }
    public Integer getRatingDeltaChallenger() { return ratingDeltaChallenger; }
    public Integer getRatingDeltaOpponent() { return ratingDeltaOpponent; }
    public String getMovesJson() { return movesJson; }
    public long getVersion() { return version; }

    public boolean isParticipant(UUID userId) { return challengerId.equals(userId) || opponentId.equals(userId); }
    public boolean isChallenger(UUID userId) { return challengerId.equals(userId); }
    public UUID otherOf(UUID userId) { return challengerId.equals(userId) ? opponentId : challengerId; }
    public boolean isExpired(Instant now) { return state == ChallengeState.PENDING && !now.isBefore(expiresAt); }

    public void accept(String initialState, Instant now, Instant playUntil) { this.state = ChallengeState.ACCEPTED; this.movesJson = initialState; this.expiresAt = playUntil; }
    public void decline() { this.state = ChallengeState.DECLINED; }
    public void expire() { this.state = ChallengeState.EXPIRED; }
    public void updateState(String movesJson, int scoreChallenger, int scoreOpponent) { this.movesJson = movesJson; this.scoreChallenger = scoreChallenger; this.scoreOpponent = scoreOpponent; }
    public void finish(UUID winnerId, Instant now, int deltaChallenger, int deltaOpponent) {
        this.state = ChallengeState.FINISHED;
        this.winnerId = winnerId;
        this.finishedAt = now;
        this.ratingDeltaChallenger = deltaChallenger;
        this.ratingDeltaOpponent = deltaOpponent;
    }
}
