package com.exiwave.calls.group;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public final class GroupCallRepositories {
    private GroupCallRepositories() {}

    public interface Calls extends JpaRepository<GroupCall, UUID> {
        Optional<GroupCall> findFirstByGroupIdAndStateOrderByCreatedAtDesc(UUID groupId, GroupCall.State state);
        @Query("select c from GroupCall c where c.state = com.exiwave.calls.group.GroupCall$State.ACTIVE and c.createdAt < :before")
        List<GroupCall> findActiveOlderThan(Instant before);
    }

    public interface Participants extends JpaRepository<GroupCallParticipant, GroupCallParticipant.Key> {
        List<GroupCallParticipant> findByCallId(UUID callId);
        Optional<GroupCallParticipant> findByCallIdAndUserId(UUID callId, UUID userId);
        long countByCallIdAndLeftAtIsNull(UUID callId);
    }
}
