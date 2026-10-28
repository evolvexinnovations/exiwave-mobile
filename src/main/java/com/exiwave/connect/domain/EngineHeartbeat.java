package com.exiwave.connect.domain;

import jakarta.persistence.*;

import java.time.Instant;

/** Liveness of the execution worker per backend instance (feeds the System Health panel). */
@Entity
@Table(name = "engine_heartbeat")
public class EngineHeartbeat {
    @Id @Column(name = "instance_id", length = 100) private String instanceId;
    @Column(name = "beat_at", nullable = false) private Instant beatAt;
    @Column(name = "started_at", nullable = false) private Instant startedAt;
    @Column(nullable = false) private long processed;

    protected EngineHeartbeat() {}
    public EngineHeartbeat(String instanceId, Instant now) { this.instanceId = instanceId; this.beatAt = now; this.startedAt = now; }

    public String getInstanceId() { return instanceId; }
    public Instant getBeatAt() { return beatAt; }
    public Instant getStartedAt() { return startedAt; }
    public long getProcessed() { return processed; }
    public void beat(Instant now, long processed) { this.beatAt = now; this.processed = processed; }
}
