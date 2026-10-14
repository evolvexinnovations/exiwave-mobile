package com.exiwave.privacy;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public final class PolicyRepositories {
    private PolicyRepositories() {}

    public interface Policies extends JpaRepository<CommunicationPolicy, UUID> {}

    public interface PersonRules extends JpaRepository<PolicyPersonRule, UUID> {
        List<PolicyPersonRule> findByUserId(UUID userId);
        Optional<PolicyPersonRule> findByUserIdAndSubjectUserIdAndChannel(UUID userId, UUID subjectUserId, Channel channel);
        long countByUserId(UUID userId);
        @Modifying @Query("delete from PolicyPersonRule r where r.userId = :userId or r.subjectUserId = :userId")
        int deleteAllInvolving(UUID userId);
    }

    public interface Windows extends JpaRepository<PolicyScheduleWindow, UUID> {
        List<PolicyScheduleWindow> findByUserId(UUID userId);
        @Modifying @Query("delete from PolicyScheduleWindow w where w.userId = :userId and w.channel = :channel")
        int deleteByUserIdAndChannel(UUID userId, Channel channel);
        @Modifying @Query("delete from PolicyScheduleWindow w where w.userId = :userId")
        int deleteByUserId(UUID userId);
    }

    public interface Overrides extends JpaRepository<PolicyOverride, UUID> {
        List<PolicyOverride> findByUserIdAndUntilAfter(UUID userId, Instant now);
        Optional<PolicyOverride> findByIdAndUserId(UUID id, UUID userId);
        @Modifying @Query("delete from PolicyOverride o where o.until < :before")
        int deleteExpired(Instant before);
        @Modifying @Query("delete from PolicyOverride o where o.userId = :userId")
        int deleteByUserId(UUID userId);
    }
}
