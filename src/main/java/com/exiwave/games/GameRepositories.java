package com.exiwave.games;

import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.UUID;

public final class GameRepositories {
    private GameRepositories() {}

    public interface Challenges extends JpaRepository<GameChallenge, UUID> {
        @Query("select c from GameChallenge c where (c.challengerId = :userId or c.opponentId = :userId) and c.state in :states order by c.createdAt desc")
        List<GameChallenge> findMineInStates(UUID userId, Collection<ChallengeState> states, Pageable pageable);

        @Query("select c from GameChallenge c where c.state = 'PENDING' and c.expiresAt <= :now")
        List<GameChallenge> findExpiredPending(Instant now, Pageable pageable);

        @Query("select count(c) from GameChallenge c where c.challengerId = :userId and c.state = 'PENDING'")
        long countPendingBy(UUID userId);

        List<GameChallenge> findByChallengerIdOrOpponentId(UUID challengerId, UUID opponentId);

        @Modifying @Query("delete from GameChallenge c where c.challengerId = :userId or c.opponentId = :userId")
        int deleteAllInvolving(UUID userId);
    }

    public interface Ratings extends JpaRepository<GameRating, GameRating.Key> {
        List<GameRating> findByUserIdOrderByGameAsc(UUID userId);
        List<GameRating> findByGameAndUserIdInOrderByRatingDescWinsDesc(GameType game, Collection<UUID> userIds, Pageable pageable);
        @Modifying @Query("delete from GameRating r where r.userId = :userId")
        int deleteByUserId(UUID userId);
    }
}
