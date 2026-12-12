package com.exiwave.memory;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public final class MemoryRepositories {
    private MemoryRepositories() {}

    public interface Settings extends JpaRepository<MemoryEntities.Setting, UUID> {}

    public interface Entries extends JpaRepository<MemoryEntities.Entry, UUID> {
        Page<MemoryEntities.Entry> findByUserIdOrderByCreatedAtDesc(UUID userId, Pageable pageable);
        List<MemoryEntities.Entry> findByUserIdOrderByCreatedAtDesc(UUID userId);
        Optional<MemoryEntities.Entry> findByIdAndUserId(UUID id, UUID userId);
        long countByUserId(UUID userId);
        @Modifying @Query("delete from MemoryEntry e where e.userId = :userId")
        int deleteByUserId(UUID userId);
    }

    public interface Turns extends JpaRepository<MemoryEntities.Turn, UUID> {
        Page<MemoryEntities.Turn> findByUserIdOrderByCreatedAtDesc(UUID userId, Pageable pageable);
        /** Postgres full-text search over the user's own turns (dictionary 'simple': no stemming, works for any language). */
        @Query(value = "select * from assistant_turn where user_id = :userId and created_at >= :since "
                + "and to_tsvector('simple', content) @@ plainto_tsquery('simple', :query) order by created_at desc limit :limit", nativeQuery = true)
        List<MemoryEntities.Turn> search(UUID userId, String query, java.time.Instant since, int limit);
        @Modifying @Query(value = "delete from assistant_turn where user_id = :userId and id not in "
                + "(select id from assistant_turn where user_id = :userId order by created_at desc limit :keep)", nativeQuery = true)
        int trim(UUID userId, int keep);
        @Modifying @Query("delete from AssistantTurn t where t.createdAt < :before")
        int deleteOlderThan(java.time.Instant before);
        @Modifying @Query("delete from AssistantTurn t where t.userId = :userId")
        int deleteByUserId(UUID userId);
        long countByUserId(UUID userId);
        /** Only this user's turns, only these exchanges. */
        @Modifying @Query("delete from AssistantTurn t where t.userId = :userId and t.exchangeId in :exchangeIds")
        int deleteExchanges(UUID userId, java.util.Collection<UUID> exchangeIds);
    }
}
