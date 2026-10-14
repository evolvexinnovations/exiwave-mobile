package com.exiwave.identity;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.time.Instant;
import java.util.Optional;
import java.util.UUID;

public interface OtpChallengeRepository extends JpaRepository<OtpChallenge, UUID> {
    Optional<OtpChallenge> findFirstByPhoneHashAndPurposeOrderByCreatedAtDesc(String phoneHash, String purpose);

    @Modifying
    @Query("delete from OtpChallenge o where o.expiresAt < :before")
    int deleteExpired(Instant before);
}
