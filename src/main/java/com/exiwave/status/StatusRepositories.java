package com.exiwave.status;

import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public final class StatusRepositories {
    private StatusRepositories() {}

    public interface Posts extends JpaRepository<StatusPost, UUID> {
        @Query("select p from StatusPost p where p.authorId = :authorId and p.deletedAt is null and p.expiresAt > :now order by p.createdAt desc")
        List<StatusPost> activeByAuthor(UUID authorId, Instant now);

        @Query("select p from StatusPost p where p.authorId in :authors and p.deletedAt is null and p.expiresAt > :now order by p.createdAt desc")
        List<StatusPost> activeByAuthors(List<UUID> authors, Instant now, Pageable pageable);

        @Query("select p.id from StatusPost p where p.expiresAt < :now")
        List<UUID> expiredIds(Instant now, Pageable pageable);

        @Modifying @Query("delete from StatusPost p where p.id in :ids")
        int deleteByIds(List<UUID> ids);

        @Query("select p.id from StatusPost p where p.authorId = :authorId")
        List<UUID> idsByAuthor(UUID authorId);

        long countByAuthorIdAndCreatedAtAfter(UUID authorId, Instant after);
    }

    public interface Audiences extends JpaRepository<StatusAudience, StatusAudience.Key> {
        List<StatusAudience> findByStatusId(UUID statusId);
        boolean existsByStatusIdAndUserId(UUID statusId, UUID userId);
    }

    public interface Views extends JpaRepository<StatusView, StatusView.Key> {
        List<StatusView> findByStatusId(UUID statusId);
        @Modifying @Query("delete from StatusView v where v.viewerId = :viewerId")
        int deleteByViewer(UUID viewerId);
    }
}
