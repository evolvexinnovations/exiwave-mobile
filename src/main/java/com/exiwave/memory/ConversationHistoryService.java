package com.exiwave.memory;

import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

/**
 * Server-side Exi conversation history so "what did we discuss last week?" works across devices.
 * Separate from structured memory entries: this stores the turns themselves. Strictly gated by the
 * user's Memory setting — nothing is stored while it is off, and turning it off deletes the history.
 * Bounded: last {@value #KEEP} turns per user, {@link #RETENTION} days.
 */
@Service
public class ConversationHistoryService {
    public static final int KEEP = 200;
    public static final Duration RETENTION = Duration.ofDays(90);
    static final int MAX_CONTENT = 2000;

    public record TurnView(String role, String content, Instant at) {}

    private final MemoryRepositories.Turns turns;
    private final MemoryService memory;
    private final Clock clock;

    public ConversationHistoryService(MemoryRepositories.Turns turns, MemoryService memory, Clock clock) {
        this.turns = turns;
        this.memory = memory;
        this.clock = clock;
    }

    /** Stores a user/assistant turn when memory is on; returns false (and stores nothing) otherwise. */
    @Transactional
    public boolean record(UUID userId, String role, String content) { return record(userId, role, content, null); }

    /** As {@link #record(UUID, String, String)}, tagged with the app's exchange id so it can be cleared later. */
    @Transactional
    public boolean record(UUID userId, String role, String content, UUID exchangeId) {
        if (content == null || content.isBlank() || !memory.isEnabled(userId)) return false;
        String c = content.length() > MAX_CONTENT ? content.substring(0, MAX_CONTENT) : content;
        turns.save(new MemoryEntities.Turn(userId, "assistant".equals(role) ? "assistant" : "user", c, clock.instant(), exchangeId));
        if (turns.countByUserId(userId) > KEEP + 20) turns.trim(userId, KEEP);
        return true;
    }

    /** Most recent turns, oldest first (used when the app sends no history of its own). */
    @Transactional(readOnly = true)
    public List<TurnView> recent(UUID userId, int limit) {
        if (!memory.isEnabled(userId)) return List.of();
        List<MemoryEntities.Turn> page = turns.findByUserIdOrderByCreatedAtDesc(userId, PageRequest.of(0, Math.min(limit, 50))).getContent();
        return page.reversed().stream().map(t -> new TurnView(t.getRole(), t.getContent(), t.getCreatedAt())).toList();
    }

    /** Full-text search over the last {@code days} days (1–90). Empty when memory is off. */
    @Transactional(readOnly = true)
    public List<TurnView> search(UUID userId, String query, int days) {
        if (!memory.isEnabled(userId) || query == null || query.isBlank()) return List.of();
        Instant since = clock.instant().minus(Duration.ofDays(Math.max(1, Math.min(days, 90))));
        return turns.search(userId, query.trim(), since, 30).stream().map(t -> new TurnView(t.getRole(), t.getContent(), t.getCreatedAt())).toList();
    }

    /**
     * 12 Dec (owner): "Clear this prompt" / "Clear chat" in the Exi Assistant. Deletes this user's turns of exactly
     * these exchanges (a question and its answer each). Other exchanges, other users and Memory entries are untouched.
     */
    @Transactional
    public int forget(UUID userId, java.util.Collection<UUID> exchangeIds) {
        if (exchangeIds == null || exchangeIds.isEmpty()) return 0;
        return turns.deleteExchanges(userId, java.util.Set.copyOf(exchangeIds));
    }

    @Transactional
    public int purgeOld() { return turns.deleteOlderThan(clock.instant().minus(RETENTION)); }
}
