package com.exiwave.games.room;

import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public final class RoomRepositories {
    private RoomRepositories() {}

    public interface Rooms extends JpaRepository<GameRoom, UUID> {
        @Query("select r.id from GameRoom r where r.state = :state")
        List<UUID> findIdsByState(RoomState state);

        @Query("select r from GameRoom r where r.state = 'LOBBY' and r.expiresAt <= :now")
        List<GameRoom> findExpiredLobbies(Instant now, Pageable pageable);

        long countByHostIdAndStateIn(UUID hostId, Collection<RoomState> states);

        Optional<GameRoom> findFirstByRematchOfOrderByCreatedAtAsc(UUID rematchOf);

        @Query("select r from GameRoom r join GameRoomPlayer p on p.id.roomId = r.id where p.id.userId = :userId and r.state in :states order by r.createdAt desc")
        List<GameRoom> findMineInStates(UUID userId, Collection<RoomState> states, Pageable pageable);

        @Query("select r from GameRoom r join GameRoomPlayer p on p.id.roomId = r.id where p.id.userId = :userId and r.state = 'FINISHED' order by r.finishedAt desc")
        List<GameRoom> findFinishedOf(UUID userId, Pageable pageable);

        @Modifying @Query("delete from GameRoom r where r.hostId = :userId")
        int deleteHostedBy(UUID userId);
    }

    public interface Players extends JpaRepository<GameRoomPlayer, RoomUserId> {
        List<GameRoomPlayer> findByIdRoomIdOrderBySeatAsc(UUID roomId);
        List<GameRoomPlayer> findByIdRoomIdIn(Collection<UUID> roomIds);
        @Modifying @Query("delete from GameRoomPlayer p where p.id.userId = :userId")
        int deleteByUser(UUID userId);
    }

    public interface Invites extends JpaRepository<GameRoomInvite, RoomUserId> {
        List<GameRoomInvite> findByIdRoomId(UUID roomId);
        @Modifying @Query("delete from GameRoomInvite i where i.id.userId = :userId")
        int deleteByUser(UUID userId);
    }
}
