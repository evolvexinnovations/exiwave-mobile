package com.exiwave.calls;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

/** Signalling-session metadata only. Media flows peer-to-peer or through TURN, never through here. */
@Entity
@Table(name = "call_session")
public class CallSession {
    @Id
    private UUID id;
    @Column(name = "caller_id", nullable = false)
    private UUID callerId;
    @Column(name = "callee_id", nullable = false)
    private UUID calleeId;
    @Column(name = "caller_device_id", nullable = false)
    private UUID callerDeviceId;
    @Column(name = "callee_device_id")
    private UUID calleeDeviceId;
    @Column(nullable = false, length = 8)
    private String media;
    @Column(name = "screen_share", nullable = false)
    private boolean screenShare;
    @Enumerated(EnumType.STRING) @Column(nullable = false, length = 12)
    private CallState state = CallState.RINGING;
    @Column(name = "end_reason", length = 16)
    private String endReason;
    @Column(name = "created_at", nullable = false)
    private Instant createdAt;
    @Column(name = "accepted_at")
    private Instant acceptedAt;
    @Column(name = "connected_at")
    private Instant connectedAt;
    @Column(name = "ended_at")
    private Instant endedAt;
    @Version
    private long version;

    protected CallSession() {}

    public CallSession(UUID callerId, UUID calleeId, UUID callerDeviceId, String media, Instant now) {
        this.id = UUID.randomUUID();
        this.callerId = callerId;
        this.calleeId = calleeId;
        this.callerDeviceId = callerDeviceId;
        this.media = media;
        this.createdAt = now;
    }

    public UUID getId() { return id; }
    public UUID getCallerId() { return callerId; }
    public UUID getCalleeId() { return calleeId; }
    public UUID getCallerDeviceId() { return callerDeviceId; }
    public UUID getCalleeDeviceId() { return calleeDeviceId; }
    public String getMedia() { return media; }
    public boolean isScreenShare() { return screenShare; }
    public CallState getState() { return state; }
    public String getEndReason() { return endReason; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getAcceptedAt() { return acceptedAt; }
    public Instant getConnectedAt() { return connectedAt; }
    public Instant getEndedAt() { return endedAt; }

    public boolean isParticipant(UUID userId) { return callerId.equals(userId) || calleeId.equals(userId); }
    public UUID peerOf(UUID userId) { return callerId.equals(userId) ? calleeId : callerId; }
    public boolean isLive() { return state != CallState.ENDED; }

    public void accept(UUID calleeDeviceId, Instant now) {
        this.state = CallState.ACCEPTED;
        this.calleeDeviceId = calleeDeviceId;
        this.acceptedAt = now;
    }
    public void connected(Instant now) {
        this.state = CallState.CONNECTED;
        this.connectedAt = now;
    }
    public void setScreenShare(boolean on) { this.screenShare = on; }
    public void end(String reason, Instant now) {
        if (state == CallState.ENDED) return;
        this.state = CallState.ENDED;
        this.endReason = reason;
        this.endedAt = now;
    }
}
