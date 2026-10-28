package com.exiwave.common.audit;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.time.Instant;
import java.util.UUID;

public interface AuditEventRepository extends JpaRepository<AuditEvent, UUID>, org.springframework.data.jpa.repository.JpaSpecificationExecutor<AuditEvent> {
    Page<AuditEvent> findByActorUserIdOrderByOccurredAtDesc(UUID actorUserId, Pageable pageable);

    @Modifying
    @Query("delete from AuditEvent a where a.occurredAt < :before")
    int deleteOlderThan(Instant before);

    @Modifying
    @Query("update AuditEvent a set a.actorUserId = null, a.actorDeviceId = null where a.actorUserId = :userId")
    int anonymizeActor(UUID userId);
}
