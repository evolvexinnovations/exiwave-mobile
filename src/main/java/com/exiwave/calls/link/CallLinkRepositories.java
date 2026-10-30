package com.exiwave.calls.link;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public final class CallLinkRepositories {
    private CallLinkRepositories() {}

    public interface Links extends JpaRepository<CallLink, UUID> {
        Optional<CallLink> findByToken(String token);
        @Query("select l from CallLink l where l.creatorId = :u and l.revokedAt is null order by coalesce(l.scheduledAt, l.createdAt) desc")
        List<CallLink> mine(@Param("u") UUID userId);
        @Query("select count(l) from CallLink l where l.creatorId = :u and l.revokedAt is null")
        long countActive(@Param("u") UUID userId);
        @Modifying @Query("update CallLink l set l.revokedAt = :now where l.creatorId = :u and l.revokedAt is null")
        int revokeAllBy(@Param("u") UUID userId, @Param("now") Instant now);
    }

    public interface Presences extends JpaRepository<CallLink.Presence, CallLink.PresenceKey> {
        @Query("select p from CallLinkPresence p where p.linkId = :l and p.leftAt is null")
        List<CallLink.Presence> inCall(@Param("l") UUID linkId);
        @Modifying @Query("delete from CallLinkPresence p where p.userId = :u")
        int deleteByUserId(@Param("u") UUID userId);
    }
}
