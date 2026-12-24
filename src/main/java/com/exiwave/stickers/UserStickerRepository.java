package com.exiwave.stickers;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface UserStickerRepository extends JpaRepository<UserSticker, UUID> {
    List<UserSticker> findByUserIdOrderByUpdatedAtDesc(UUID userId);
    Optional<UserSticker> findByUserIdAndKey(UUID userId, String key);
    long countByUserId(UUID userId);
    @Modifying @Query("delete from UserSticker s where s.userId = :userId") int deleteAllForUser(UUID userId);
}
