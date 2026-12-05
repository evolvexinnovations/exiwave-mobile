package com.exiwave.calls;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public interface CallSessionRepository extends JpaRepository<CallSession, UUID> {
    @Query("select c from CallSession c where c.state <> com.exiwave.calls.CallState.ENDED and (c.callerId = :userId or c.calleeId = :userId)")
    List<CallSession> findLiveForUser(UUID userId);

    @Query("select c from CallSession c where c.state = :state and c.createdAt < :before")
    List<CallSession> findStale(CallState state, Instant before, Pageable pageable);

    @Query("select c from CallSession c where c.state = com.exiwave.calls.CallState.ACCEPTED and c.acceptedAt < :before")
    List<CallSession> findStuckInSetup(Instant before, Pageable pageable);

    @Query("select c from CallSession c where c.state = com.exiwave.calls.CallState.CONNECTED and c.connectedAt < :before")
    List<CallSession> findOverMaxDuration(Instant before, Pageable pageable);

    // 5 Dec: calls I deleted from my log (call_log_hidden) are left out.
    @Query(value = "select * from call_session c where (c.caller_id = :userId or c.callee_id = :userId) "
            + "and not exists (select 1 from call_log_hidden h where h.user_id = :userId and h.call_id = c.id) order by c.created_at desc",
            countQuery = "select count(*) from call_session c where (c.caller_id = :userId or c.callee_id = :userId) "
            + "and not exists (select 1 from call_log_hidden h where h.user_id = :userId and h.call_id = c.id)",
            nativeQuery = true)
    Page<CallSession> history(UUID userId, Pageable pageable);

    @Modifying @Query("delete from CallSession c where c.state = com.exiwave.calls.CallState.ENDED and c.endedAt < :before")
    int deleteEndedBefore(Instant before);

    @Modifying @Query("delete from CallSession c where c.callerId = :userId or c.calleeId = :userId")
    int deleteAllInvolving(UUID userId);
}
