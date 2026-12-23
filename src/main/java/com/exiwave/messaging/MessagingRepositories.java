package com.exiwave.messaging;

import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public final class MessagingRepositories {
    private MessagingRepositories() {}

    public interface Envelopes extends JpaRepository<MessageEnvelope, UUID> {
        Optional<MessageEnvelope> findBySenderIdAndClientMessageId(UUID senderId, String clientMessageId);

        @Query(value = "select nextval('message_sequence')", nativeQuery = true)
        long nextSequence();

        /** 23 Dec: newest number handed out in a conversation (0 when it has none yet). */
        @Query(value = "select coalesce((select last_seq from conversation_sequence where conversation_key = :key), 0)", nativeQuery = true)
        long lastConvSeq(@org.springframework.data.repository.query.Param("key") String key);

        /** Numbers in (after, upTo] of envelopes this device sent itself (it never receives those). */
        @Query("select e.convSeq from MessageEnvelope e where e.conversationKey = :key and e.senderDeviceId = :deviceId and e.convSeq > :after order by e.convSeq asc")
        List<Long> ownConvSeqs(@org.springframework.data.repository.query.Param("key") String key,
                               @org.springframework.data.repository.query.Param("deviceId") UUID deviceId,
                               @org.springframework.data.repository.query.Param("after") long after, Pageable page);

        @Query("select e.id from MessageEnvelope e where e.expiresAt < :now")
        List<UUID> findExpiredIds(Instant now, Pageable pageable);

        /**
         * Envelopes nothing is waiting on any more: every delivery is READ or dead, except the sender's own
         * other devices, which only ever save (PERSISTED). A recipient that has SAVED but not yet READ keeps
         * the (ciphertext-free) record, so the read receipt can still reach the sender when they open the
         * chat; expiry removes it either way.
         */
        @Query("select e.id from MessageEnvelope e where e.id in :candidates and not exists (select d from MessageDelivery d where d.envelopeId = e.id and (d.state in (com.exiwave.messaging.DeliveryState.QUEUED, com.exiwave.messaging.DeliveryState.DELIVERED) or (d.state = com.exiwave.messaging.DeliveryState.PERSISTED and d.recipientUserId <> e.senderId)))")
        List<UUID> findFullyAcknowledged(Collection<UUID> candidates);


        @Modifying @Query("delete from MessageEnvelope e where e.id in :ids")
        int deleteByIds(Collection<UUID> ids);

        @Query("select e.id from MessageEnvelope e where e.senderId = :userId")
        List<UUID> findIdsBySender(UUID userId);
    }

    public interface Deliveries extends JpaRepository<MessageDelivery, UUID> {
        /** 23 Dec (resync): this device's deliveries in one conversation after a number, oldest first, any live state. */
        @Query("select d from MessageDelivery d, MessageEnvelope e where e.id = d.envelopeId and d.recipientDeviceId = :deviceId "
                + "and e.conversationKey = :key and e.convSeq > :after "
                + "and d.state not in (com.exiwave.messaging.DeliveryState.EXPIRED, com.exiwave.messaging.DeliveryState.DROPPED) order by e.convSeq asc")
        List<MessageDelivery> findForDeviceInConversation(@org.springframework.data.repository.query.Param("deviceId") UUID deviceId,
                                                          @org.springframework.data.repository.query.Param("key") String key,
                                                          @org.springframework.data.repository.query.Param("after") long after, Pageable page);

        @Query("select d from MessageDelivery d where d.recipientDeviceId = :deviceId and d.state in (com.exiwave.messaging.DeliveryState.QUEUED, com.exiwave.messaging.DeliveryState.DELIVERED) order by d.queuedAt asc, d.id asc")
        List<MessageDelivery> findPendingForDevice(UUID deviceId, Pageable pageable);

        @Query("select count(d) from MessageDelivery d where d.recipientDeviceId = :deviceId and d.state in (com.exiwave.messaging.DeliveryState.QUEUED, com.exiwave.messaging.DeliveryState.DELIVERED)")
        long countPendingForDevice(UUID deviceId);

        /** 11 Dec: messages in one group this device hasn't fetched yet (control envelopes - reactions, edits... - not counted). */
        @Query("select count(d) from MessageDelivery d, MessageEnvelope e where e.id = d.envelopeId and d.recipientDeviceId = :deviceId and e.groupId = :groupId and e.contentType not in :control and d.state in (com.exiwave.messaging.DeliveryState.QUEUED, com.exiwave.messaging.DeliveryState.DELIVERED)")
        long countPendingInGroup(UUID deviceId, UUID groupId, Collection<String> control);

        /** 11 Dec: one-to-one messages from one person this device hasn't fetched yet. */
        @Query("select count(d) from MessageDelivery d, MessageEnvelope e where e.id = d.envelopeId and d.recipientDeviceId = :deviceId and e.senderId = :senderId and e.groupId is null and e.contentType not in :control and d.state in (com.exiwave.messaging.DeliveryState.QUEUED, com.exiwave.messaging.DeliveryState.DELIVERED)")
        long countPendingFromSender(UUID deviceId, UUID senderId, Collection<String> control);

        Optional<MessageDelivery> findByEnvelopeIdAndRecipientDeviceId(UUID envelopeId, UUID deviceId);
        List<MessageDelivery> findByEnvelopeId(UUID envelopeId);

        @Query("select d from MessageDelivery d where d.expiresAt < :now and d.state in (com.exiwave.messaging.DeliveryState.QUEUED, com.exiwave.messaging.DeliveryState.DELIVERED)")
        List<MessageDelivery> findExpired(Instant now, Pageable pageable);

        @Modifying @Query("update MessageDelivery d set d.state = com.exiwave.messaging.DeliveryState.DROPPED, d.ciphertext = null where d.recipientDeviceId = :deviceId and d.state in (com.exiwave.messaging.DeliveryState.QUEUED, com.exiwave.messaging.DeliveryState.DELIVERED)")
        int dropPendingForDevice(UUID deviceId);

        /**
         * 18 Dec: hand what still waits for a replaced phone to the new phone of the same account. The old ciphertext was
         * sealed to the old phone's keys, so it is cleared: the new phone shows "Waiting for this message" and asks the
         * sender's phone to send it again (the app's resend path).
         */
        @Modifying @Query("update MessageDelivery d set d.recipientDeviceId = :toDeviceId, d.ciphertext = null where d.recipientDeviceId = :fromDeviceId and d.state in (com.exiwave.messaging.DeliveryState.QUEUED, com.exiwave.messaging.DeliveryState.DELIVERED) and not exists (select x.id from MessageDelivery x where x.envelopeId = d.envelopeId and x.recipientDeviceId = :toDeviceId)")
        int movePendingToDevice(UUID fromDeviceId, UUID toDeviceId);

        @Modifying @Query("delete from MessageDelivery d where d.recipientUserId = :userId")
        int deleteByRecipient(UUID userId);
    }
}
