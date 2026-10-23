package com.exiwave.calls.group;

import jakarta.persistence.*;

import java.io.Serializable;
import java.time.Instant;
import java.util.Objects;
import java.util.UUID;

@Entity
@Table(name = "group_call_participant")
@IdClass(GroupCallParticipant.Key.class)
public class GroupCallParticipant {
    public static class Key implements Serializable {
        private UUID callId; private UUID userId;
        public Key() {}
        public Key(UUID callId, UUID userId) { this.callId = callId; this.userId = userId; }
        @Override public boolean equals(Object o) { return o instanceof Key k && Objects.equals(callId, k.callId) && Objects.equals(userId, k.userId); }
        @Override public int hashCode() { return Objects.hash(callId, userId); }
    }
    @Id @Column(name = "call_id") private UUID callId;
    @Id @Column(name = "user_id") private UUID userId;
    @Column(name = "joined_at", nullable = false) private Instant joinedAt;
    @Column(name = "left_at") private Instant leftAt;

    protected GroupCallParticipant() {}
    public GroupCallParticipant(UUID callId, UUID userId, Instant now) { this.callId = callId; this.userId = userId; this.joinedAt = now; }
    public UUID getCallId() { return callId; }
    public UUID getUserId() { return userId; }
    public Instant getJoinedAt() { return joinedAt; }
    public Instant getLeftAt() { return leftAt; }
    public boolean isPresent() { return leftAt == null; }
    public void rejoin(Instant now) { this.joinedAt = now; this.leftAt = null; }
    public void leave(Instant now) { this.leftAt = now; }
}
