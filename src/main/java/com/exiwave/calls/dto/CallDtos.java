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
                           boolean outgoing, Instant alertedAt, boolean myCaptionsConsent, boolean peerCaptionsConsent) {}

    /** A participant's own consent to have their speech captioned / translated during this call. */
    public record CaptionsConsent(@NotNull Boolean share) {}
    /** Optional body of a decline: reason BUSY = the callee's phone is on a normal phone call. */
    public record DeclineRequest(@Pattern(regexp = "BUSY") String reason) {}

    /** Translate one finalized caption segment of the OTHER participant's speech. Text is never stored or logged. */
    public record CaptionTranslateRequest(@NotBlank @Size(max = 600) String text, @NotBlank @Pattern(regexp = "[a-z]{2,3}") String to,
                                          @Pattern(regexp = "[a-z]{2,3}") String from) {}
    /** {@code translated=false}: the translation service was unavailable and {@code text} is the original. */
    public record CaptionTranslateResult(String text, String to, boolean translated) {}

    /**
     * Aggregate media statistics a participant measured for this call (no audio, no content).
     * Unknown values are null. Only whitelisted enumerations are accepted so metric tags stay bounded.
     */
    public record QualityReport(@Pattern(regexp = "livekit|p2p") String transport,
                                @Pattern(regexp = "opus|pcmu|pcma|g722|other") String codec,
                                @Pattern(regexp = "host|srflx|prflx|relay|unknown") String candidateType,
                                @jakarta.validation.constraints.PositiveOrZero @jakarta.validation.constraints.Max(60_000) Double rttMs,
                                @jakarta.validation.constraints.PositiveOrZero @jakarta.validation.constraints.Max(10_000) Double jitterMs,
                                @jakarta.validation.constraints.PositiveOrZero @jakarta.validation.constraints.Max(100) Double packetLossPct,
                                @jakarta.validation.constraints.PositiveOrZero @jakarta.validation.constraints.Max(10_000) Double bitrateKbps,
                                @jakarta.validation.constraints.PositiveOrZero @jakarta.validation.constraints.Max(1_000) Integer reconnects,
                                @jakarta.validation.constraints.PositiveOrZero @jakarta.validation.constraints.Max(600_000) Long setupMs) {}

    /** Opaque signalling payload (SDP offer/answer, ICE candidate, screen-share toggle, hold on/off during a SIM call — TC-128); relayed, never parsed. */
    public record Signal(@NotBlank @Pattern(regexp = "offer|answer|ice-candidate|screen-share|renegotiate|mute|hold") String kind,
                         @NotNull @Size(max = 65536) String payload) {}

    public record IceServer(List<String> urls, String username, String credential) {}
    /** LiveKit room access for one participant of one call. The token is scoped to that room only. */
    public record LiveKitAccess(String url, String room, String token, String identity, Instant expiresAt) {}

    /** `transport` tells the app how media flows: "livekit" (rooms) or "p2p" (direct WebRTC with these ICE servers). */
    public record IceConfig(List<IceServer> iceServers, Instant expiresAt, String transport) {}
}
