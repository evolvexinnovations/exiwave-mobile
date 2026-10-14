package com.exiwave.common.idempotency;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.time.Instant;

public interface IdempotencyRecordRepository extends JpaRepository<IdempotencyRecord, String> {
    @Modifying @Query("delete from IdempotencyRecord r where r.expiresAt < :before")
    int deleteExpired(Instant before);
}
