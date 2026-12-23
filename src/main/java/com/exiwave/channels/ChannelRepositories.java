package com.exiwave.channels;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public final class ChannelRepositories {
    private ChannelRepositories() {}

    public interface Channels extends JpaRepository<Channel, UUID> {
        /** 23 Dec: channels whose paid verification plan has ended. */
        @Query("select c from Channel c where c.verified = true and c.verifiedUntil is not null and c.verifiedUntil < :now")
        java.util.List<Channel> findVerifiedUntilBefore(@org.springframework.data.repository.query.Param("now") java.time.Instant now);
        @Query("select c from Channel c where c.deletedAt is null and (:q = '' or lower(c.name) like lower(concat('%', :q, '%')) or lower(c.description) like lower(concat('%', :q, '%'))) order by c.verified desc, c.createdAt desc")
        Page<Channel> directory(String q, Pageable pageable);
        /** 23 Dec: Find Channels — who-can-find, the viewer's blocks and categories (allCats = no category filter). */
        @Query(value = "select c.* from channel c where c.deleted_at is null and c.taken_down_at is null "
                + "and (:q = '' or lower(c.name) like lower(concat('%', :q, '%')) or lower(c.description) like lower(concat('%', :q, '%'))) "
                + "and not exists (select 1 from channel_block b where b.user_id = :viewer and b.channel_id = c.id) "
                + "and (:allCats or c.category in (:cats)) "
                + "and (c.discoverable = 'EVERYONE' "
                + "  or exists (select 1 from channel_admin a where a.channel_id = c.id and a.user_id = :viewer) "
                + "  or exists (select 1 from channel_follow f where f.channel_id = c.id and f.user_id = :viewer) "
                + "  or (c.discoverable = 'CONTACTS' and exists (select 1 from contact k where k.owner_id = c.owner_id and k.contact_user_id = :viewer))) "
                + "order by c.verified desc, c.created_at desc",
                countQuery = "select count(*) from channel c where c.deleted_at is null and c.taken_down_at is null "
                + "and (:q = '' or lower(c.name) like lower(concat('%', :q, '%')) or lower(c.description) like lower(concat('%', :q, '%'))) "
                + "and not exists (select 1 from channel_block b where b.user_id = :viewer and b.channel_id = c.id) "
                + "and (:allCats or c.category in (:cats)) "
                + "and (c.discoverable = 'EVERYONE' "
                + "  or exists (select 1 from channel_admin a where a.channel_id = c.id and a.user_id = :viewer) "
                + "  or exists (select 1 from channel_follow f where f.channel_id = c.id and f.user_id = :viewer) "
                + "  or (c.discoverable = 'CONTACTS' and exists (select 1 from contact k where k.owner_id = c.owner_id and k.contact_user_id = :viewer)))",
                nativeQuery = true)
        Page<Channel> discover(String q, UUID viewer, java.util.List<String> cats, boolean allCats, Pageable pageable);
        @Query("select count(c) from Channel c where c.ownerId = :ownerId and c.deletedAt is null")
        long countOwned(UUID ownerId);
    }

    public interface Admins extends JpaRepository<ChannelEntities.Admin, ChannelEntities.MemberKey> {
        List<ChannelEntities.Admin> findByChannelId(UUID channelId);
        List<ChannelEntities.Admin> findByUserId(UUID userId);
        @Modifying @Query("delete from ChannelAdmin a where a.userId = :userId")
        int deleteByUserId(UUID userId);
    }

    public interface Follows extends JpaRepository<ChannelEntities.Follow, ChannelEntities.MemberKey> {
        List<ChannelEntities.Follow> findByUserId(UUID userId);
        List<ChannelEntities.Follow> findByChannelIdAndMutedFalse(UUID channelId);
        long countByChannelId(UUID channelId);
        /** 3 Dec: admins' followers list, newest first. */
        Page<ChannelEntities.Follow> findByChannelIdOrderByFollowedAtDesc(UUID channelId, Pageable pageable);
        @Modifying @Query("delete from ChannelFollow f where f.userId = :userId")
        int deleteByUserId(UUID userId);
    }

    public interface Posts extends JpaRepository<ChannelEntities.Post, UUID> {
        @Query("select p from ChannelPost p where p.channelId = :channelId and p.deletedAt is null and p.createdAt < :before order by p.createdAt desc")
        List<ChannelEntities.Post> page(UUID channelId, Instant before, Pageable pageable);
        @Query("select max(p.createdAt) from ChannelPost p where p.channelId = :channelId and p.deletedAt is null")
        Instant lastPostAt(UUID channelId);
    }

    public interface Reactions extends JpaRepository<ChannelEntities.Reaction, ChannelEntities.ReactionKey> {
        List<ChannelEntities.Reaction> findByPostIdIn(List<UUID> postIds);
        @Modifying @Query("delete from ChannelReaction r where r.userId = :userId")
        int deleteByUserId(UUID userId);
    }

    public interface VerificationRequests extends JpaRepository<ChannelVerificationRequest, UUID> {
        java.util.Optional<ChannelVerificationRequest> findFirstByChannelIdOrderByCreatedAtDesc(UUID channelId);
        java.util.Optional<ChannelVerificationRequest> findFirstByChannelIdAndStatus(UUID channelId, String status);
        Page<ChannelVerificationRequest> findByStatusOrderByCreatedAtAsc(String status, Pageable pageable);
        /** 23 Dec: paid (priority) requests first, then oldest first. */
        @org.springframework.data.jpa.repository.Query("select r from ChannelVerificationRequest r where r.status = :status order by case when r.plan is null then 1 else 0 end, r.createdAt asc")
        Page<ChannelVerificationRequest> queue(@org.springframework.data.repository.query.Param("status") String status, Pageable pageable);
    }

    public interface VerificationPayments extends JpaRepository<ChannelVerificationPayment, UUID> {
        java.util.Optional<ChannelVerificationPayment> findByProviderOrderId(String orderId);
        java.util.List<ChannelVerificationPayment> findTop5ByChannelIdOrderByCreatedAtDesc(UUID channelId);
    }
}
