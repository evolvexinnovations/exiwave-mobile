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
    String name();
}
