package com.exiwave.messaging.historysync;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public final class HistorySyncRepositories {
    private HistorySyncRepositories() {}
    public interface Syncs extends JpaRepository<HistorySync, UUID> {
        List<HistorySync> findByToDeviceIdAndStateOrderByCreatedAtDesc(UUID toDeviceId, HistorySync.State state);
        List<HistorySync> findByToDeviceId(UUID toDeviceId);
        @Modifying @Query("delete from HistorySync s where s.expiresAt <= :now")
        int deleteExpired(Instant now);
        @Modifying @Query("delete from HistorySync s where s.userId = :userId")
        int deleteByUserId(UUID userId);
    }
    public interface Chunks extends JpaRepository<HistorySyncChunk, HistorySyncChunk.Key> {
        long countBySyncId(UUID syncId);
        @Modifying @Query("delete from HistorySyncChunk c where c.syncId = :syncId")
        int deleteBySyncId(UUID syncId);
        @Modifying @Query(value = "delete from history_sync_chunk where sync_id in (select id from history_sync where expires_at <= :now)", nativeQuery = true)
        int deleteExpired(Instant now);
        @Modifying @Query(value = "delete from history_sync_chunk where sync_id in (select id from history_sync where user_id = :userId)", nativeQuery = true)
        int deleteByUserId(UUID userId);
    }
}
