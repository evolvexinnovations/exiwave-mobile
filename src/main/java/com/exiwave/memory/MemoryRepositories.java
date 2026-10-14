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
}
