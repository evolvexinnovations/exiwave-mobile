package com.exiwave.backup;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.util.Optional;
import java.util.UUID;

public interface BackupManifestRepository extends JpaRepository<BackupManifest, UUID> {
    Page<BackupManifest> findByUserIdOrderByCreatedAtDesc(UUID userId, Pageable pageable);
    Optional<BackupManifest> findByIdAndUserId(UUID id, UUID userId);
    long countByUserId(UUID userId);
    @Modifying @Query("delete from BackupManifest b where b.userId = :userId")
    int deleteByUserId(UUID userId);
}
