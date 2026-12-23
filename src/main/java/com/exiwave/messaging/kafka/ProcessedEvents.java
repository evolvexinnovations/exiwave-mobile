package com.exiwave.messaging.kafka;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

import java.sql.Timestamp;
import java.time.Clock;
import java.util.UUID;

/**
 * "Has this consumer group already handled this event?" (23 Dec). One row per (group, eventId) in
 * kafka_processed_event. {@link #claim} inserts the mark in the CALLER's transaction: if the caller's own work
 * then fails, the mark rolls back with it, so the event is handled again on redelivery; if the work committed,
 * a redelivered or duplicate event finds the mark and is skipped.
 */
@Component
@ConditionalOnProperty(prefix = "exiwave.kafka", name = "enabled", havingValue = "true")
public class ProcessedEvents {
    private final JdbcTemplate jdbc;
    private final Clock clock;

    public ProcessedEvents(JdbcTemplate jdbc, Clock clock) {
        this.jdbc = jdbc;
        this.clock = clock;
    }

    /** True the first time for (group, eventId); false when it was already handled (duplicate / redelivery). */
    public boolean claim(String group, UUID eventId) {
        return jdbc.update("INSERT INTO kafka_processed_event (consumer_group, event_id, processed_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING",
                group, eventId, Timestamp.from(clock.instant())) == 1;
    }

    public boolean seen(String group, UUID eventId) {
        Integer n = jdbc.queryForObject("SELECT count(*) FROM kafka_processed_event WHERE consumer_group = ? AND event_id = ?",
                Integer.class, group, eventId);
        return n != null && n > 0;
    }
}
