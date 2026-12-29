package com.exiwave.notifications.push;

import java.util.List;
import java.util.Map;

/**
 * Port for push delivery. Payloads carry ids and types only. A provider accepting a request is not
 * delivery; results distinguish accepted, retryable failure, and invalid token.
 */
public interface PushProvider {
    record PushMessage(String outboxId, String token, String type, Map<String, String> data, boolean highPriority) {}

    enum Outcome { ACCEPTED, RETRYABLE_FAILURE, INVALID_TOKEN, PERMANENT_FAILURE }

    record PushResult(String outboxId, Outcome outcome, String ticket, String error) {}

    List<PushResult> send(List<PushMessage> batch);

    /** A delivery receipt: status "ok" or "error" (with the provider's error, e.g. DeviceNotRegistered). */
    record Receipt(String status, String error) {}

    /**
     * 28 Dec: receipts for earlier tickets, by ticket id. A ticket missing from the map has no receipt yet.
     * Providers without receipts return an empty map.
     */
    default Map<String, Receipt> receipts(List<String> ticketIds) { return Map.of(); }
    String name();
}
