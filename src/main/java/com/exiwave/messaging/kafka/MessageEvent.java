package com.exiwave.messaging.kafka;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.databind.ObjectMapper;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;

/**
 * The one event schema on {@code exiwave.message.created} (23 Dec, schema version 1). Validated on the way in
 * (outbox writer: a bad event fails the send's transaction, loudly) and on the way out (consumers: a bad event
 * is never retried, it goes straight to the dead-letter topic).
 *
 * <ul>
 *   <li>{@code eventId}: what consumers dedupe on. message.created: the envelope id. push.requested: derived from
 *       the push's dedupe key, so the same push can't become two events.</li>
 *   <li>{@code messageId} = the server envelope id; {@code clientMessageId} = the UUID the sending app made (the
 *       send itself is deduped on (senderId, clientMessageId)).</li>
 *   <li>{@code conversationId} = "d:&lt;a&gt;:&lt;b&gt;" / "g:&lt;groupId&gt;", also the Kafka key, so one chat's events stay in
 *       order on one partition; {@code convSeq} = the message's number in that chat.</li>
 * </ul>
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record MessageEvent(int schema, UUID eventId, String type, UUID messageId, String clientMessageId,
                           String conversationId, Long convSeq, String conversationType, UUID senderId,
                           UUID recipientUserId, UUID groupId, String contentType, Instant createdAt, Push push) {

    public static final int SCHEMA = 1;
    public static final String MESSAGE_CREATED = "message.created";
    public static final String PUSH_REQUESTED = "push.requested";

    /** One push to one user (optionally one device), exactly as NotificationService expects it. */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record Push(UUID userId, UUID deviceId, String pushType, String dedupeKey, Map<String, String> data,
                       boolean highPriority, boolean bypassQuietHours) {}

    /** A schema problem: never retried (the same bytes will fail the same way), straight to the dead-letter topic. */
    public static class InvalidEventException extends RuntimeException {
        public InvalidEventException(String message) { super(message); }
    }

    /** Stable event id for a push: the same dedupe key always gives the same id. */
    public static UUID pushEventId(String dedupeKey) {
        return UUID.nameUUIDFromBytes(("push.requested:" + dedupeKey).getBytes(StandardCharsets.UTF_8));
    }

    public MessageEvent validate() {
        if (schema != SCHEMA) throw new InvalidEventException("unsupported schema " + schema);
        if (eventId == null) throw new InvalidEventException("eventId missing");
        if (messageId == null) throw new InvalidEventException("messageId missing");
        if (conversationId == null || conversationId.isBlank() || conversationId.length() > 128) throw new InvalidEventException("conversationId missing");
        if (createdAt == null) throw new InvalidEventException("createdAt missing");
        switch (type == null ? "" : type) {
            case MESSAGE_CREATED -> {
                if (senderId == null) throw new InvalidEventException("senderId missing");
                if (!"DIRECT".equals(conversationType) && !"GROUP".equals(conversationType)) throw new InvalidEventException("bad conversationType");
                if (contentType == null || contentType.isBlank()) throw new InvalidEventException("contentType missing");
                if (push != null) throw new InvalidEventException("message.created carries no push");
            }
            case PUSH_REQUESTED -> {
                if (push == null || push.userId() == null || push.pushType() == null || push.pushType().isBlank()
                        || push.dedupeKey() == null || push.dedupeKey().isBlank())
                    throw new InvalidEventException("push incomplete");
                if (!eventId.equals(pushEventId(push.dedupeKey()))) throw new InvalidEventException("push eventId mismatch");
            }
            default -> throw new InvalidEventException("unknown type " + type);
        }
        return this;
    }

    public String toJson(ObjectMapper mapper) {
        try {
            return mapper.writeValueAsString(validate());
        } catch (com.fasterxml.jackson.core.JsonProcessingException e) {
            throw new IllegalStateException("event not serializable", e);
        }
    }

    /** Parse + validate; anything malformed is an {@link InvalidEventException}. */
    public static MessageEvent parse(ObjectMapper mapper, String json) {
        if (json == null || json.isBlank()) throw new InvalidEventException("empty record");
        try {
            return mapper.readValue(json, MessageEvent.class).validate();
        } catch (InvalidEventException e) {
            throw e;
        } catch (Exception e) {
            throw new InvalidEventException("unreadable: " + e.getClass().getSimpleName());
        }
    }
}
