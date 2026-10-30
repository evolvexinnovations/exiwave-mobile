package com.exiwave.messaging.historysync;

import jakarta.persistence.*;

import java.io.Serializable;
import java.util.Objects;
import java.util.UUID;

@Entity
@Table(name = "history_sync_chunk")
@IdClass(HistorySyncChunk.Key.class)
public class HistorySyncChunk {
    public static class Key implements Serializable {
        private UUID syncId; private int idx;
        public Key() {}
        public Key(UUID syncId, int idx) { this.syncId = syncId; this.idx = idx; }
        @Override public boolean equals(Object o) { return o instanceof Key k && Objects.equals(syncId, k.syncId) && idx == k.idx; }
        @Override public int hashCode() { return Objects.hash(syncId, idx); }
    }
    @Id @Column(name = "sync_id") private UUID syncId;
    @Id @Column(name = "idx") private int idx;
    @Column(name = "data", nullable = false) private byte[] data;
    protected HistorySyncChunk() {}
    public HistorySyncChunk(UUID syncId, int idx, byte[] data) { this.syncId = syncId; this.idx = idx; this.data = data; }
    public byte[] getData() { return data; }
}
