package com.exiwave.circles.verification;

import org.springframework.data.jpa.repository.JpaRepository;

import java.time.Instant;
import java.util.Optional;
import java.util.UUID;

public interface EmailCheckRepository extends JpaRepository<EmailCheck, UUID> {
    Optional<EmailCheck> findFirstByCircleIdAndVerifiedAtIsNullOrderByCreatedAtDesc(UUID circleId);
    long countByUserIdAndCreatedAtAfter(UUID userId, Instant after);
    Optional<EmailCheck> findFirstByCircleIdAndSectorAndVerifiedAtAfterOrderByVerifiedAtDesc(UUID circleId, String sector, Instant after);
    Optional<EmailCheck> findFirstByCircleIdAndSectorAndEmailHashAndVerifiedAtAfterOrderByVerifiedAtDesc(UUID circleId, String sector, String emailHash, Instant after);
}
