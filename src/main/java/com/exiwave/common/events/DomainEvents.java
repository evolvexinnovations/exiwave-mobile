package com.exiwave.common.events;

import java.util.UUID;

/**
 * Cross-domain application events. Published with Spring's ApplicationEventPublisher; consumed by
 * other domains (e.g. realtime pushes a frame, notifications enqueues a push). All are plain data
 * carrying ids only.
 */
public final class DomainEvents {
    private DomainEvents() {}

    /** A user's communication policy changed; caches invalidate, devices re-sync. */
    public record PolicyChanged(UUID userId, long version) {}

    /** A device was revoked; its sessions, queue rows and push tokens are gone. */
    public record DeviceRevoked(UUID userId, UUID deviceId) {}
    /** 18 Dec: signing in on a new phone replaced this one (single-device rule); published just before its DeviceRevoked. */
    public record DeviceReplaced(UUID userId, UUID oldDeviceId, UUID newDeviceId) {}

    /** Account state changed (SUSPENDED, DELETION_REQUESTED, DELETED, ACTIVE). */
    public record AccountStateChanged(UUID userId, String state) {}

    /** Something is waiting for a recipient device (message, group event, status, call). */
    public record RealtimeFrame(UUID userId, UUID deviceId, String type, Object payload) {}

    /** Membership/settings change in a group; messaging turns it into a queued system envelope for members. */
    /** detail (5 Dec): what changed, for "group.updated" — e.g. {name: "New name"}, {description: "1"}, {photo: "set"}. */
    public record GroupEvent(UUID groupId, String type, UUID actorId, UUID subjectId, java.util.List<UUID> memberIds, java.util.Map<String, String> detail) {
        public GroupEvent(UUID groupId, String type, UUID actorId, UUID subjectId, java.util.List<UUID> memberIds) { this(groupId, type, actorId, subjectId, memberIds, java.util.Map.of()); }
    }

    /** A device's last realtime socket closed on this instance (the app was backgrounded, closed or lost network). */
    public record DeviceDisconnected(UUID userId, UUID deviceId) {}

    /**
     * H-02 fix: an access session was revoked (logout, "log out this session", refresh-token reuse/theft,
     * device revocation, account suspension/deletion) — its open WebSocket, if any, must be closed now.
     * REST already re-checks {@code TokenRevocationCheck} on every request, but the STOMP connection was
     * authenticated once at CONNECT and otherwise kept delivering to it indefinitely.
     */
    public record SessionRevoked(UUID userId, UUID deviceId, UUID sessionId, String reason) {}

    /** A push notification should be considered for the user (subject to policy + device tokens). */
    public record PushRequested(UUID userId, UUID onlyDeviceId, String type, String dedupeKey, java.util.Map<String, String> data,
                                boolean highPriority, boolean bypassQuietHours) {}

    /**
     * A message envelope was created (direct or group), published inside the send's transaction. 23 Dec: when
     * Kafka is on, messaging.kafka.MessageOutboxWriter turns it into an outbox row in that same transaction
     * (MessageOutboxRelay publishes it, MessageEventConsumers consume it), without changing the in-process RealtimeFrame
     * and PushRequested delivery (still the source of truth; this is an additional event stream).
     * conversationKey is DisappearingService.directKey(...)/groupKey(...) — the same canonical per-
     * conversation key used elsewhere, so Kafka partitioning preserves per-conversation ordering.
     */
    public record MessageCreated(UUID envelopeId, String conversationType, String conversationKey, UUID senderId,
                                 UUID recipientUserId, UUID groupId, String contentType, long sequence, java.time.Instant createdAt) {}

    /** Official-account announcement committed (AppAdminService.postAnnouncement); triggers AnnouncementChatFanOut
     * to also deliver it as a real direct chat message to every active user (closing the "chat as well" gap from
     * the 8 Dec request), in addition to the Channel post + Status update already sent synchronously.
     * announcementId is the official_announcement row's id (V94) - carried in the chat payload too, so a later
     * delete can find and retract exactly this message client-side (see AnnouncementRetracted below). */
    public record AnnouncementPosted(UUID announcementId, String text, java.time.Instant postedAt, String mediaUrl, String mediaType) {}

    /** AppAdminService.deleteAnnouncement: the channel post + status were already pulled back synchronously
     * (removeChannelPost/removeStatus); this triggers AnnouncementChatFanOut to also retract the direct chat
     * message from every active user's chat list - a plaintext "official.retract" control envelope the client
     * matches by announcementId (see messageStore.ts), same spirit as an ordinary user's "delete for everyone". */
    public record AnnouncementRetracted(UUID announcementId, java.time.Instant postedAt, java.time.Instant retractedAt) {}
}
