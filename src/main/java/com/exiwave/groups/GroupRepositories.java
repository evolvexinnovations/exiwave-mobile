package com.exiwave.groups;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public final class GroupRepositories {
    private GroupRepositories() {}

    public interface Groups extends JpaRepository<GroupChat, UUID> {}

    public interface GroupAvatars extends JpaRepository<GroupAvatar, UUID> {}

    public interface InviteLinks extends JpaRepository<GroupInviteLink, UUID> {
        Optional<GroupInviteLink> findByToken(String token);
    }

    public interface JoinRequests extends JpaRepository<GroupJoinRequest, UUID> {
        List<GroupJoinRequest> findByGroupIdAndStateOrderByCreatedAtAsc(UUID groupId, String state);
        Optional<GroupJoinRequest> findByGroupIdAndUserIdAndState(UUID groupId, UUID userId, String state);
        long countByGroupIdAndState(UUID groupId, String state);
        @Modifying @Query("delete from GroupJoinRequest r where r.userId = :userId")
        int deleteByUserId(UUID userId);
    }

    public interface Members extends JpaRepository<GroupMember, UUID> {
        Optional<GroupMember> findByGroupIdAndUserId(UUID groupId, UUID userId);
        List<GroupMember> findByGroupId(UUID groupId);
        long countByGroupId(UUID groupId);
        Page<GroupMember> findByUserId(UUID userId, Pageable pageable);
        List<GroupMember> findByUserId(UUID userId);
        @Query("select m.userId from GroupMember m where m.groupId = :groupId")
        List<UUID> memberIds(UUID groupId);
        /** 12 Dec: whether two people are both members of at least one group that still exists. */
        @Query("select count(a) > 0 from GroupMember a, GroupMember b, GroupChat g where a.groupId = b.groupId and g.id = a.groupId and g.deletedAt is null and a.userId = :a and b.userId = :b")
        boolean shareGroup(UUID a, UUID b);
        @Modifying @Query("delete from GroupMember m where m.userId = :userId")
        int deleteByUserId(UUID userId);
    }

    public interface Invites extends JpaRepository<GroupInvite, UUID> {
        Optional<GroupInvite> findByIdAndInviteeId(UUID id, UUID inviteeId);
        Page<GroupInvite> findByInviteeIdAndStateOrderByCreatedAtDesc(UUID inviteeId, String state, Pageable pageable);
        Page<GroupInvite> findByInviteeIdAndStateNotOrderByCreatedAtDesc(UUID inviteeId, String state, Pageable pageable);
        Optional<GroupInvite> findByGroupIdAndInviteeIdAndState(UUID groupId, UUID inviteeId, String state);
        @Modifying @Query("update GroupInvite i set i.state = 'EXPIRED' where i.state = 'PENDING' and i.expiresAt < :now")
        int expire(Instant now);
        @Modifying @Query("delete from GroupInvite i where i.inviteeId = :userId or i.inviterId = :userId")
        int deleteAllInvolving(UUID userId);
    }
}
