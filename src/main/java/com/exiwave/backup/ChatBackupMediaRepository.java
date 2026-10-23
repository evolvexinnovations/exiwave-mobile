package com.exiwave.backup;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.util.List;
import java.util.UUID;

public interface ChatBackupMediaRepository extends JpaRepository<ChatBackupMedia, ChatBackupMediaId> {
    @Query("select m.id.mediaId from ChatBackupMedia m where m.id.userId = :userId")
    List<String> mediaIds(UUID userId);

    long countByIdUserId(UUID userId);

    @Query("select coalesce(sum(m.sizeBytes),0) from ChatBackupMedia m where m.id.userId = :userId")
    long totalMediaBytes(UUID userId);

    @Modifying
    @Query("delete from ChatBackupMedia m where m.id.userId = :userId")
    int deleteAllForUser(UUID userId);
}
