package com.exiwave.identity.passkey;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public final class PasskeyRepositories {
    private PasskeyRepositories() {}

    public interface Credentials extends JpaRepository<PasskeyEntities.Credential, UUID> {
        List<PasskeyEntities.Credential> findByUserIdOrderByCreatedAtAsc(UUID userId);
        Optional<PasskeyEntities.Credential> findByCredentialId(String credentialId);
        Optional<PasskeyEntities.Credential> findByIdAndUserId(UUID id, UUID userId);
        long countByUserId(UUID userId);
        @Modifying @Query("delete from PasskeyCredential c where c.userId = :userId")
        int deleteByUserId(UUID userId);
    }

    public interface Challenges extends JpaRepository<PasskeyEntities.Challenge, UUID> {
        @Modifying @Query("delete from PasskeyChallenge c where c.expiresAt < :before")
        int deleteExpired(Instant before);
        @Modifying @Query("delete from PasskeyChallenge c where c.userId = :userId")
        int deleteByUserId(UUID userId);
    }
}
