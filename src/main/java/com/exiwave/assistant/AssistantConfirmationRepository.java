package com.exiwave.assistant;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.time.Instant;
import java.util.Optional;
import java.util.UUID;

public interface AssistantConfirmationRepository extends JpaRepository<AssistantConfirmation, UUID> {
    Optional<AssistantConfirmation> findByIdAndUserId(UUID id, UUID userId);
    @Modifying @Query("delete from AssistantConfirmation c where c.expiresAt < :before")
    int deleteExpired(Instant before);
    @Modifying @Query("delete from AssistantConfirmation c where c.userId = :userId")
    int deleteByUserId(UUID userId);
}
