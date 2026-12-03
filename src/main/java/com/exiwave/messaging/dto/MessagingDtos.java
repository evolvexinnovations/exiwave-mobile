package com.exiwave.messaging.dto;

import com.exiwave.messaging.DeliveryState;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

public final class MessagingDtos {
    private MessagingDtos() {}

    /**
     * {@code ciphertext} is the base64 envelope for every recipient device; {@code deviceCiphertexts}
     * (device id -> base64) overrides it per device for protocols that encrypt per device.
     * {@code clientMessageId} makes the request idempotent per sender.
     */
    public record SendDirectRequest(@NotNull UUID recipientUserId,
                                    @NotBlank @Size(max = 64) @Pattern(regexp = "[A-Za-z0-9._:-]+") String clientMessageId,
                                    @NotBlank @Size(max = 32) @Pattern(regexp = "[a-z0-9-]+") String contentType,
                                    @Size(max = 2048) String header,
                                    @NotBlank String ciphertext,
                                    @Size(max = 50) Map<UUID, @NotBlank String> deviceCiphertexts,
                                    @Min(60) @Max(604800) Integer ttlSeconds) {}

    public record SendGroupRequest(@NotNull UUID groupId,
                                   @NotBlank @Size(max = 64) @Pattern(regexp = "[A-Za-z0-9._:-]+") String clientMessageId,
                                   @NotBlank @Size(max = 32) @Pattern(regexp = "[a-z0-9-]+") String contentType,
                                   @Size(max = 2048) String header,
                                   @NotBlank String ciphertext,
                                   @Size(max = 500) Map<UUID, @NotBlank String> deviceCiphertexts,
                                   @Min(60) @Max(604800) Integer ttlSeconds,
                                   /* @mentions (ids only, never text): those members get a "mention" push. Optional. */
                                   @Size(max = 256) List<UUID> mentions,
                                   Boolean mentionAll) {
        /** Pre-mention shape (older callers and tests). */
        public SendGroupRequest(UUID groupId, String clientMessageId, String contentType, String header, String ciphertext,
                                Map<UUID, String> deviceCiphertexts, Integer ttlSeconds) {
            this(groupId, clientMessageId, contentType, header, ciphertext, deviceCiphertexts, ttlSeconds, null, null);
        }
    }

    /** Outcome per recipient device; a sender learns only counts, never another user's device list. */
    /** {@code disappearAt} (TC-258, last so older apps ignore it): when this message disappears, server time; null = never. */
    public record SendResult(UUID envelopeId, String clientMessageId, long sequence, Instant acceptedAt, Instant expiresAt,
                             int queuedDevices, int skippedDevices, boolean duplicate, Instant disappearAt) {}

    public record InboundEnvelope(UUID deliveryId, UUID envelopeId, UUID senderId, UUID senderDeviceId, String clientMessageId,
                                  String conversationType, UUID groupId, String contentType, String header, String ciphertext,
                                  long sequence, Instant sentAt, Instant expiresAt, DeliveryState state, Instant disappearAt) {}

    /** TC-258: turn the chat's disappearing timer on (24 h, 7 d, 30 d) or off (0). Exactly one of peerId / groupId. */
    public record DisappearingRequest(UUID peerId, UUID groupId, @NotNull @Min(0) @Max(2592000) Integer ttlSeconds) {}
    public record DisappearingView(String conversationType, UUID peerId, UUID groupId, int ttlSeconds, UUID changedBy, Instant changedAt) {}

    public record SyncResponse(List<InboundEnvelope> envelopes, boolean hasMore) {}

    public record Ack(@NotNull UUID envelopeId, @NotNull DeliveryState state) {}

    public record AckRequest(@NotEmpty @Size(max = 500) List<@Valid Ack> acks) {}

    public record AckResponse(int applied) {}
}
