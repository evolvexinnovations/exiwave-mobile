package com.exiwave.memory;

import com.exiwave.common.api.PageResponse;
import com.exiwave.common.audit.AuditService;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import com.exiwave.common.lifecycle.AccountDataEraser;
import com.exiwave.common.lifecycle.AccountDataExporter;
import com.exiwave.common.security.AuthenticatedUser;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Optional personal memory for @exi. Strictly opt-in; the server holds entries only while the
 * setting is on (opting out deletes them). Entries are short, user-inspectable, correctable,
 * exportable and carry provenance. The assistant reads a user's own entries only.
 *
 * Data flow: entries live in PostgreSQL (encrypted at rest by RDS) and are included verbatim in the
 * assistant prompt for that user only when an AI provider is configured. No cross-user retrieval.
 */
@Service
public class MemoryService implements AccountDataEraser, AccountDataExporter {
    private static final int MAX_ENTRIES = 500;

    private final MemoryRepositories.Settings settings;
    private final MemoryRepositories.Entries entries;
    private final MemoryRepositories.Turns turns;
    private final AuditService audit;
    private final Clock clock;

    public MemoryService(MemoryRepositories.Settings settings, MemoryRepositories.Entries entries, MemoryRepositories.Turns turns, AuditService audit, Clock clock) {
        this.settings = settings;
        this.entries = entries;
        this.turns = turns;
        this.audit = audit;
        this.clock = clock;
    }

    public record SettingView(boolean enabled, Instant enabledAt, long entryCount) {}
    public record EntryView(UUID id, String content, String source, String sourceRef, Instant createdAt, Instant updatedAt) {}
    public record EntryRequest(@NotBlank @Size(max = 1000) String content) {}

    @Transactional(readOnly = true)
    public SettingView setting(AuthenticatedUser me) {
        var s = settings.findById(me.userId());
        return new SettingView(s.map(MemoryEntities.Setting::isEnabled).orElse(false), s.map(MemoryEntities.Setting::getEnabledAt).orElse(null), entries.countByUserId(me.userId()));
    }

    @Transactional
    public SettingView setEnabled(AuthenticatedUser me, boolean enabled) {
        Instant now = clock.instant();
        MemoryEntities.Setting s = settings.findById(me.userId()).orElseGet(() -> new MemoryEntities.Setting(me.userId(), now));
        s.set(enabled, now);
        settings.save(s);
        if (!enabled) { entries.deleteByUserId(me.userId()); turns.deleteByUserId(me.userId()); }   // off = forget, including conversation history
        audit.success(me.userId(), me.deviceId(), enabled ? "MEMORY_ENABLED" : "MEMORY_DISABLED", "memory", me.userId().toString());
        return setting(me);
    }

    public boolean isEnabled(UUID userId) {
        return settings.findById(userId).map(MemoryEntities.Setting::isEnabled).orElse(false);
    }

    @Transactional
    public EntryView add(AuthenticatedUser me, String content, String source, String sourceRef) {
        if (!isEnabled(me.userId())) throw new ApiException(ErrorCode.BUSINESS_RULE_VIOLATION, "Personal memory is turned off.");
        if (entries.countByUserId(me.userId()) >= MAX_ENTRIES) throw ApiException.badRequest("Memory is full; delete some entries first.");
        return view(entries.save(new MemoryEntities.Entry(me.userId(), content.trim(), source, sourceRef, clock.instant())));
    }

    @Transactional(readOnly = true)
    public PageResponse<EntryView> list(AuthenticatedUser me, int page, int size) {
        return PageResponse.from(entries.findByUserIdOrderByCreatedAtDesc(me.userId(), PageRequest.of(page, Math.min(size, 200))), MemoryService::view);
    }

    /** For the assistant: the user's own entries (bounded). */
    @Transactional(readOnly = true)
    public List<String> recall(UUID userId, int limit) {
        if (!isEnabled(userId)) return List.of();
        return entries.findByUserIdOrderByCreatedAtDesc(userId, PageRequest.of(0, Math.min(limit, 50))).getContent().stream().map(MemoryEntities.Entry::getContent).toList();
    }

    @Transactional
    public EntryView correct(AuthenticatedUser me, UUID id, EntryRequest req) {
        MemoryEntities.Entry e = entries.findByIdAndUserId(id, me.userId()).orElseThrow(() -> ApiException.notFound("Memory entry"));
        e.setContent(req.content().trim(), clock.instant());
        return view(entries.save(e));
    }

    @Transactional
    public void delete(AuthenticatedUser me, UUID id) {
        entries.findByIdAndUserId(id, me.userId()).ifPresent(entries::delete);
    }

    static EntryView view(MemoryEntities.Entry e) {
        return new EntryView(e.getId(), e.getContent(), e.getSource(), e.getSourceRef(), e.getCreatedAt(), e.getUpdatedAt());
    }

    @Override
    public String domain() { return "memory"; }

    /** For Exi's search_memory tool: entries whose text contains any of the query words (blank query = everything, newest first). */
    @Transactional(readOnly = true)
    public List<EntryView> search(UUID userId, String query, int limit) {
        if (!isEnabled(userId)) return List.of();
        List<String> words = query == null ? List.of() : java.util.Arrays.stream(query.toLowerCase(java.util.Locale.ROOT).split("\\W+")).filter(w -> w.length() > 2).toList();
        return entries.findByUserIdOrderByCreatedAtDesc(userId).stream()
                .filter(e -> words.isEmpty() || words.stream().anyMatch(w -> e.getContent().toLowerCase(java.util.Locale.ROOT).contains(w)))
                .limit(Math.min(limit, 50)).map(MemoryService::view).toList();
    }

    @Override
    public void eraseUserData(UUID userId) {
        turns.deleteByUserId(userId);
        entries.deleteByUserId(userId);
        settings.deleteById(userId);
    }

    @Override
    public Object exportUserData(UUID userId) {
        return Map.of("enabled", isEnabled(userId), "entries", entries.findByUserIdOrderByCreatedAtDesc(userId).stream().map(MemoryService::view).toList());
    }
}
