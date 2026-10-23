package com.exiwave.calls.group;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "group_call")
public class GroupCall {
    public enum State { ACTIVE, ENDED }

    @Id private UUID id;
    @Column(name = "group_id", nullable = false) private UUID groupId;
    @Column(name = "started_by", nullable = false) private UUID startedBy;
    @Column(nullable = false, length = 8) private String media;
    @Enumerated(EnumType.STRING) @Column(nullable = false, length = 8) private State state = State.ACTIVE;
    @Column(name = "created_at", nullable = false) private Instant createdAt;
    @Column(name = "ended_at") private Instant endedAt;
    @Column(name = "peak_participants", nullable = false) private int peakParticipants;

    protected GroupCall() {}
    public GroupCall(UUID groupId, UUID startedBy, String media, Instant now) {
        this.id = UUID.randomUUID(); this.groupId = groupId; this.startedBy = startedBy; this.media = media; this.createdAt = now;
    }
    public UUID getId() { return id; }
    public UUID getGroupId() { return groupId; }
    public UUID getStartedBy() { return startedBy; }
    public String getMedia() { return media; }
    public State getState() { return state; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getEndedAt() { return endedAt; }
    public int getPeakParticipants() { return peakParticipants; }
    public boolean isActive() { return state == State.ACTIVE; }
    public void end(Instant now) { this.state = State.ENDED; this.endedAt = now; }
    public void notePeak(int n) { if (n > peakParticipants) peakParticipants = n; }
}
