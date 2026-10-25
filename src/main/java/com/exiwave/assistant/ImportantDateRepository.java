package com.exiwave.assistant;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface ImportantDateRepository extends JpaRepository<ImportantDate, UUID> {
    List<ImportantDate> findByUserIdOrderByMonthAscDayAsc(UUID userId);
    Optional<ImportantDate> findByIdAndUserId(UUID id, UUID userId);
    long countByUserId(UUID userId);
    @Modifying @Query("delete from ImportantDate d where d.userId = :userId")
    int deleteByUserId(UUID userId);
}
