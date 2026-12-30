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

        @Query("select p from StatusPost p where p.authorId in :authors and p.deletedAt is null and p.createdAt <= :now and p.expiresAt > :now order by p.createdAt desc")
        List<StatusPost> activeByAuthors(List<UUID> authors, Instant now, Pageable pageable);

        /** 8 Dec (owner): official ExiWave announcements reach every user regardless of contacts. */
        @Query("select p from StatusPost p where p.audience = 'EVERYONE' and p.deletedAt is null and p.createdAt <= :now and p.expiresAt > :now order by p.createdAt desc")
        List<StatusPost> activeEveryone(Instant now, Pageable pageable);

        /** Scheduled statuses whose time has come and that haven't been announced (6 Dec). */
        @Query("select p.id from StatusPost p where p.goLivePending = true and p.createdAt <= :now order by p.createdAt")
        List<UUID> dueToGoLive(Instant now, Pageable pageable);

        /** Claim one for announcing: 1 = this server announces it, 0 = another one already did. */
        @Modifying @Query("update StatusPost p set p.goLivePending = false where p.id = :id and p.goLivePending = true")
        int claimGoLive(UUID id);

        @Query("select p.id from StatusPost p where p.expiresAt < :now")
        List<UUID> expiredIds(Instant now, Pageable pageable);

        @Modifying @Query("delete from StatusPost p where p.id in :ids")
        int deleteByIds(List<UUID> ids);

        @Query("select p.id from StatusPost p where p.authorId = :authorId")
        List<UUID> idsByAuthor(UUID authorId);

        long countByAuthorIdAndCreatedAtAfter(UUID authorId, Instant after);

        /** My live reshare of this original, if any (one per person: repeated taps return the same one). */
        @Query("select p from StatusPost p where p.authorId = :authorId and p.reshareOf = :originalId and p.deletedAt is null")
        List<StatusPost> reshareBy(UUID authorId, UUID originalId);

        /** Reshares of an original (removed with it). */
        @Query("select p from StatusPost p where p.reshareOf = :originalId and p.deletedAt is null")
        List<StatusPost> resharesOf(UUID originalId);

        /** "Allow sharing" switched for all my live statuses (originals only). */
        @Modifying @Query("update StatusPost p set p.allowShare = :on where p.authorId = :authorId and p.reshareOf is null and p.deletedAt is null and p.expiresAt > :now")
        int setAllowShareForActive(UUID authorId, boolean on, Instant now);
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

    public interface Likes extends JpaRepository<StatusLike, StatusLike.Key> {
        List<StatusLike> findByStatusId(UUID statusId);
        long countByStatusId(UUID statusId);

        /** Race-free like: 1 = a new like, 0 = already liked (concurrent double taps can't hit the primary key). */
        @Modifying
        @Query(nativeQuery = true, value = "INSERT INTO status_like (status_id, user_id, liked_at) VALUES (:statusId, :userId, :likedAt) ON CONFLICT DO NOTHING")
        int insertIfAbsent(UUID statusId, UUID userId, Instant likedAt);

        /** 30 Dec: react with an emoji. 1 = a new reaction, 0 = this person already liked/reacted (then {@link #setEmoji}). */
        @Modifying
        @Query(nativeQuery = true, value = "INSERT INTO status_like (status_id, user_id, liked_at, emoji) VALUES (:statusId, :userId, :likedAt, :emoji) ON CONFLICT DO NOTHING")
        int insertReactionIfAbsent(UUID statusId, UUID userId, Instant likedAt, String emoji);

        @Modifying @Query("update StatusLike l set l.emoji = :emoji where l.statusId = :statusId and l.userId = :userId")
        int setEmoji(UUID statusId, UUID userId, String emoji);

        @Query("select l from StatusLike l where l.userId = :userId and l.statusId in :statusIds")
        List<StatusLike> reactionsAmong(UUID userId, List<UUID> statusIds);

        @Modifying @Query("delete from StatusLike l where l.statusId = :statusId and l.userId = :userId")
        int deleteLike(UUID statusId, UUID userId);

        /** Of these statuses, the ones the user liked (one query for a whole feed page). */
        @Query("select l.statusId from StatusLike l where l.userId = :userId and l.statusId in :statusIds")
        List<UUID> likedAmong(UUID userId, List<UUID> statusIds);

        @Modifying @Query("delete from StatusLike l where l.userId = :userId")
        int deleteByUser(UUID userId);
    }
}
