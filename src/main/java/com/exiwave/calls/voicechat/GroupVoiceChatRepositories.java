package com.exiwave.calls.voicechat;

import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public final class GroupVoiceChatRepositories {
    private GroupVoiceChatRepositories() {}

    public interface Chats extends JpaRepository<GroupVoiceChat, UUID> {
        @Query("select c from GroupVoiceChat c where c.groupId = :groupId and c.endedAt is null")
        Optional<GroupVoiceChat> findActive(UUID groupId);

        /** Same, holding a row lock for the rest of the transaction (serialises joins/leaves of one chat). */
        @Lock(LockModeType.PESSIMISTIC_WRITE)
        @Query("select c from GroupVoiceChat c where c.groupId = :groupId and c.endedAt is null")
        Optional<GroupVoiceChat> lockActive(UUID groupId);

        /** Race-free start: inserts only when the group has no running voice chat. 1 = created, 0 = one already runs. */
        @Modifying
        @Query(nativeQuery = true, value = "INSERT INTO group_voice_chat (id, group_id, started_by, started_at) VALUES (:id, :groupId, :startedBy, :startedAt)"
                + " ON CONFLICT (group_id) WHERE ended_at IS NULL DO NOTHING")
        int insertIfNoneRunning(UUID id, UUID groupId, UUID startedBy, Instant startedAt);

        @Query("select c from GroupVoiceChat c where c.endedAt is null")
        List<GroupVoiceChat> findAllActive();
    }

    public interface Participants extends JpaRepository<GroupVoiceChatParticipant, GroupVoiceChatParticipant.Key> {
        List<GroupVoiceChatParticipant> findByChatIdOrderByJoinedAtAsc(UUID chatId);
        Optional<GroupVoiceChatParticipant> findByChatIdAndUserId(UUID chatId, UUID userId);
        long countByChatId(UUID chatId);
        @Modifying @Query("delete from GroupVoiceChatParticipant p where p.chatId = :chatId")
        int deleteByChatId(UUID chatId);
        @Modifying @Query("delete from GroupVoiceChatParticipant p where p.userId = :userId")
        int deleteByUserId(UUID userId);
    }
}
