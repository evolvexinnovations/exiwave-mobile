package com.exiwave.circles;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

public final class CircleRepositories {
    private CircleRepositories() {}

    public interface Circles extends JpaRepository<Circle, UUID> {
        /**
         * Communities this user belongs to or is invited to (circles are invite-only: search never reveals
         * someone else's private community), with sector and verification filters.
         */
        @Query("""
                select c from Circle c, CircleMember m
                where m.circleId = c.id and m.userId = :userId and m.state in ('ACTIVE', 'INVITED') and c.deletedAt is null
                  and (:sector is null or c.sector = :sector)
                  and (:q is null or lower(c.name) like lower(concat('%', cast(:q as string), '%')) or lower(c.description) like lower(concat('%', cast(:q as string), '%')))
                  and (:verifiedOnly = false or (c.verificationStatus = 'VERIFIED' and c.verificationReviewNeeded = false
                        and (c.verificationExpiresAt is null or c.verificationExpiresAt > :now)))
                  and (:unverifiedOnly = false or not (c.verificationStatus = 'VERIFIED' and c.verificationReviewNeeded = false
                        and (c.verificationExpiresAt is null or c.verificationExpiresAt > :now)))
                order by lower(c.name)
                """)
        Page<Circle> search(@org.springframework.data.repository.query.Param("userId") UUID userId,
                            @org.springframework.data.repository.query.Param("q") String q,
                            @org.springframework.data.repository.query.Param("sector") String sector,
                            @org.springframework.data.repository.query.Param("verifiedOnly") boolean verifiedOnly,
                            @org.springframework.data.repository.query.Param("unverifiedOnly") boolean unverifiedOnly,
                            @org.springframework.data.repository.query.Param("now") java.time.Instant now, Pageable pageable);

        @Query(value = "select coalesce(sector, 'UNCLASSIFIED') as k, count(*) as n from circle where deleted_at is null group by 1", nativeQuery = true)
        List<Object[]> countBySector();

        @Query(value = """
                select case when verification_status = 'VERIFIED' and verification_expires_at is not null and verification_expires_at <= now() then 'EXPIRED'
                            else verification_status end as k, count(*) as n
                from circle where deleted_at is null group by 1""", nativeQuery = true)
        List<Object[]> countByVerificationStatus();

        @Query("select c from Circle c where c.deletedAt is null and c.verificationStatus = 'VERIFIED' and c.verificationExpiresAt is not null and c.verificationExpiresAt <= :now")
        List<Circle> expiredVerified(@org.springframework.data.repository.query.Param("now") java.time.Instant now, Pageable pageable);

        @Query("select c from Circle c where c.deletedAt is null and c.verificationStatus = 'VERIFIED' and c.expiryNotifiedAt is null and c.verificationExpiresAt is not null and c.verificationExpiresAt > :now and c.verificationExpiresAt <= :soon")
        List<Circle> expiringSoon(@org.springframework.data.repository.query.Param("now") java.time.Instant now,
                                  @org.springframework.data.repository.query.Param("soon") java.time.Instant soon, Pageable pageable);
    }

    public interface Members extends JpaRepository<CircleMember, UUID> {
        Optional<CircleMember> findByCircleIdAndUserId(UUID circleId, UUID userId);
        List<CircleMember> findByCircleIdAndState(UUID circleId, String state);
        long countByCircleIdAndState(UUID circleId, String state);
        Page<CircleMember> findByUserIdAndState(UUID userId, String state, Pageable pageable);
        /** 23 Dec: invitations I was sent (someone else invited / added me), newest first. */
        List<CircleMember> findByUserIdAndInvitedByIsNotNullOrderByInvitedAtDesc(UUID userId);
        List<CircleMember> findByUserId(UUID userId);
        @Modifying @Query("delete from CircleMember m where m.userId = :userId")
        int deleteByUserId(UUID userId);
    }

    public interface Images extends JpaRepository<CommunityImage, CommunityImage.Key> {}

    public interface Items extends JpaRepository<CircleItem, UUID> {
        /** Updates, tasks and events (announcements have their own tab and query). */
        @Query("select i from CircleItem i where i.circleId = :circleId and i.deletedAt is null and i.type <> 'ANNOUNCEMENT' order by i.createdAt desc")
        Page<CircleItem> listAll(UUID circleId, Pageable pageable);
        /** Announcements: pinned first (most recently pinned on top), then newest. */
        @Query("select i from CircleItem i where i.circleId = :circleId and i.deletedAt is null and i.type = 'ANNOUNCEMENT' order by case when i.pinnedAt is null then 1 else 0 end, i.pinnedAt desc, i.createdAt desc")
        Page<CircleItem> announcements(UUID circleId, Pageable pageable);
        @Query("select count(i) from CircleItem i where i.circleId = :circleId and i.deletedAt is null and i.type = 'ANNOUNCEMENT' and i.pinnedAt is not null")
        long countPinned(UUID circleId);
        @Query("select i from CircleItem i where i.circleId = :circleId and i.deletedAt is null and i.type = :type order by i.createdAt desc")
        Page<CircleItem> listByType(UUID circleId, String type, Pageable pageable);
        Optional<CircleItem> findByIdAndCircleId(UUID id, UUID circleId);
        @Modifying @Query("update CircleItem i set i.assignedTo = null where i.assignedTo = :userId")
        int unassign(UUID userId);
        @Modifying @Query("update CircleItem i set i.deletedAt = CURRENT_TIMESTAMP where i.createdBy = :userId and i.deletedAt is null")
        int softDeleteByAuthor(UUID userId);
    }
}
