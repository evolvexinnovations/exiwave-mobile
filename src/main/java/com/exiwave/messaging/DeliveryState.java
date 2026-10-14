package com.exiwave.messaging;

/**
 * Lifecycle of one envelope on one recipient device.
 * QUEUED: accepted by the backend and waiting for the device.
 * DELIVERED: the device acknowledged receipt over WebSocket or sync (transient receipt, not durable yet).
 * PERSISTED: the device confirmed durable local storage; the server's copy is no longer needed.
 * READ: the user read it (only reported to the sender if the reader allows read receipts).
 * EXPIRED: retention elapsed before PERSISTED. DROPPED: device queue was full or device revoked.
 */
public enum DeliveryState {
    QUEUED, DELIVERED, PERSISTED, READ, EXPIRED, DROPPED;

    public boolean isTerminal() {
        return this == PERSISTED || this == READ || this == EXPIRED || this == DROPPED;
    }
}
