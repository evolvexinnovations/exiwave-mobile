package com.exiwave.messaging.scheduled;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface ScheduledMessageRepository extends JpaRepository<ScheduledMessage, UUID> {
    Optional<ScheduledMessage> findBySenderIdAndClientMessageId(UUID senderId, String clientMessageId);

    /** The sender's list: everything still to send, plus what finished in the last week. */
    @Query("select s from ScheduledMessage s where s.senderId = :senderId and (s.status in ('SCHEDULED','SENDING','NEEDS_PHONE','FAILED') or s.updatedAt > :since) order by s.sendAt asc")
    List<ScheduledMessage> listFor(UUID senderId, Instant since);

    @Query("select count(s) from ScheduledMessage s where s.senderId = :senderId and s.status = 'SCHEDULED'")
    long countPending(UUID senderId);

    /** Due rows, claimed with SKIP LOCKED so several server instances share the work without sending twice. */
    @Query(value = "SELECT id FROM scheduled_message WHERE status = 'SCHEDULED' AND send_at <= :now ORDER BY send_at LIMIT :limit FOR UPDATE SKIP LOCKED", nativeQuery = true)
    List<UUID> claimDue(Instant now, int limit);

    /** A send interrupted by a restart goes back to the queue (sending again is safe: clientMessageId is idempotent). */
    @Modifying
    @Query(value = "UPDATE scheduled_message SET status = 'SCHEDULED', updated_at = :now WHERE status = 'SENDING' AND updated_at < :staleBefore", nativeQuery = true)
    int requeueStale(Instant staleBefore, Instant now);

    @Modifying
    @Query("delete from ScheduledMessage s where s.senderId = :userId")
    int deleteBySenderId(UUID userId);
}
