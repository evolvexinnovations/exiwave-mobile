package com.exiwave.contacts;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface UserBlockRepository extends JpaRepository<UserBlock, UUID> {
    Optional<UserBlock> findByBlockerIdAndBlockedId(UUID blockerId, UUID blockedId);
    boolean existsByBlockerIdAndBlockedId(UUID blockerId, UUID blockedId);
    Page<UserBlock> findByBlockerIdOrderByCreatedAtDesc(UUID blockerId, Pageable pageable);

    /** Blocks in either direction between {@code userId} and any of {@code others}. */
    @Query("select b from UserBlock b where (b.blockerId = :userId and b.blockedId in :others) or (b.blockedId = :userId and b.blockerId in :others)")
    List<UserBlock> findEitherDirection(UUID userId, List<UUID> others);

    @Modifying
    @Query("delete from UserBlock b where b.blockerId = :userId or b.blockedId = :userId")
    int deleteAllInvolving(UUID userId);
}
