package com.exiwave.messaging.kafka;

import java.util.Map;
import java.util.concurrent.CompletableFuture;

/** Sends one record; completes when the broker has acknowledged it (acks=all), exceptionally otherwise. */
@FunctionalInterface
public interface OutboxPublisher {
    CompletableFuture<?> send(String topic, String key, String payload, Map<String, String> headers);
}
