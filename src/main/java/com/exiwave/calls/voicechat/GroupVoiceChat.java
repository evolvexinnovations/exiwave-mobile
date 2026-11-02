package com.exiwave.calls.voicechat;

import jakarta.persistence.*;

import java.time.Duration;
import java.time.Instant;
import java.util.UUID;

/** A drop-in audio room for a group. Running while {@code endedAt} is null; at most one per group. */
@Entity
@Table(name = "group_voice_chat")
public class GroupVoiceChat {
    @Id private UUID id;
    @Column(name = "group_id", nullable = false) private UUID groupId;
    @Column(name = "started_by", nullable = false) private UUID startedBy;
    @Column(name = "started_at", nullable = false) private Instant startedAt;
    @Column(name = "empty_since") private Instant emptySince;
    @Column(name = "ended_at") private Instant endedAt;
    @Column(name = "end_reason", length = 24) private String endReason;

    protected GroupVoiceChat() {}
    public GroupVoiceChat(UUID id, UUID groupId, UUID startedBy, Instant now) {
        this.id = id; this.groupId = groupId; this.startedBy = startedBy; this.startedAt = now;
    }

    public UUID getId() { return id; }
    public UUID getGroupId() { return groupId; }
    public UUID getStartedBy() { return startedBy; }
    public Instant getStartedAt() { return startedAt; }
    public Instant getEmptySince() { return emptySince; }
    public Instant getEndedAt() { return endedAt; }
    public String getEndReason() { return endReason; }
    public boolean isActive() { return endedAt == null; }

    /** Someone is in it again. */
    public void occupied() { this.emptySince = null; }
    /** Nobody is in it any more (first time only: the clock does not restart). */
    public void emptied(Instant now) { if (emptySince == null) emptySince = now; }
    /** True when it has been empty for at least {@code ttl} at {@code now}. */
    public boolean idleFor(Duration ttl, Instant now) { return isActive() && emptySince != null && !emptySince.plus(ttl).isAfter(now); }
    public void end(Instant now, String reason) { if (endedAt == null) { endedAt = now; endReason = reason; } }
}
