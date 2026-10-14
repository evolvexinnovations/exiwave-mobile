package com.exiwave.calls.dto;

import com.exiwave.calls.CallState;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public final class CallDtos {
    private CallDtos() {}

    public record InitiateRequest(@NotNull UUID calleeId, @NotNull @Pattern(regexp = "AUDIO|VIDEO") String media) {}

    public record CallView(UUID id, UUID callerId, UUID calleeId, String media, boolean screenShare, CallState state,
                           String endReason, Instant createdAt, Instant acceptedAt, Instant connectedAt, Instant endedAt,
                           boolean outgoing) {}

    /** Opaque signalling payload (SDP offer/answer, ICE candidate, screen-share toggle); relayed, never parsed. */
    public record Signal(@NotBlank @Pattern(regexp = "offer|answer|ice-candidate|screen-share|renegotiate|mute") String kind,
                         @NotNull @Size(max = 65536) String payload) {}

    public record IceServer(List<String> urls, String username, String credential) {}
    public record IceConfig(List<IceServer> iceServers, Instant expiresAt) {}
}
