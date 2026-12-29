package com.exiwave.notifications;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public final class NotificationRepositories {
    private NotificationRepositories() {}

    public interface Outbox extends JpaRepository<PushOutbox, UUID> {
        boolean existsByDedupeKey(String dedupeKey);

        /** Claims a batch for this worker; concurrent workers on other tasks skip locked rows. */
        @Query(value = "select * from push_outbox where state = 'PENDING' and next_attempt_at <= :now order by next_attempt_at limit :limit for update skip locked", nativeQuery = true)
        List<PushOutbox> claimDue(Instant now, int limit);

        /** Sent pushes whose provider receipt hasn't been fetched yet (oldest first). */
        @Query(value = "select * from push_outbox where state = 'SENT' and receipt_checked_at is null and provider_ticket is not null and sent_at <= :sentBefore order by sent_at limit :limit for update skip locked", nativeQuery = true)
        List<PushOutbox> claimReceiptDue(Instant sentBefore, int limit);

        /** The person's own recent pushes, newest first (GET /notifications/push-log). */
        List<PushOutbox> findTop100ByUserIdOrderByCreatedAtDesc(UUID userId);

        @Modifying @Query("delete from PushOutbox o where o.createdAt < :before")
        int deleteOlderThan(Instant before);

        @Modifying @Query("delete from PushOutbox o where o.userId = :userId")
        int deleteByUserId(UUID userId);

        @Modifying @Query("update PushOutbox o set o.state = 'DROPPED', o.lastError = 'device_revoked' where o.deviceId = :deviceId and o.state = 'PENDING'")
        int dropPendingForDevice(UUID deviceId);
    }

    public interface Preferences extends JpaRepository<NotificationPreference, UUID> {}
}
