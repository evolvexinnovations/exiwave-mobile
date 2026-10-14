package com.exiwave.abuse;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.time.Instant;
import java.util.UUID;

public interface AbuseReportRepository extends JpaRepository<AbuseReport, UUID> {
    Page<AbuseReport> findByStateOrderByCreatedAtAsc(String state, Pageable pageable);
    long countByReportedUserIdAndCreatedAtAfter(UUID reportedUserId, Instant after);
    long countByReporterIdAndCreatedAtAfter(UUID reporterId, Instant after);
    @Modifying @Query("update AbuseReport r set r.reporterId = :placeholder where r.reporterId = :userId")
    int anonymizeReporter(UUID userId, UUID placeholder);
}
