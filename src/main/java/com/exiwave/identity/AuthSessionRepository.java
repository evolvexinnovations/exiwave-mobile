package com.exiwave.identity;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface AuthSessionRepository extends JpaRepository<AuthSession, UUID> {
    Optional<AuthSession> findByRefreshTokenHash(String hash);
    List<AuthSession> findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(UUID userId);
    List<AuthSession> findByUserIdAndFamilyIdAndRevokedAtIsNull(UUID userId, UUID familyId);
    List<AuthSession> findByDeviceIdAndRevokedAtIsNull(UUID deviceId);
    Optional<AuthSession> findByIdAndUserId(UUID id, UUID userId);
    long countByUserIdAndRevokedAtIsNull(UUID userId);

    @Modifying
    @Query("update AuthSession s set s.revokedAt = :now, s.revokeReason = :reason where s.userId = :userId and s.revokedAt is null")
    int revokeAllForUser(UUID userId, Instant now, String reason);

    @Modifying
    @Query("delete from AuthSession s where s.expiresAt < :before or (s.revokedAt is not null and s.revokedAt < :before)")
    int deleteStale(Instant before);
}
