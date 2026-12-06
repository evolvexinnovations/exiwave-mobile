package com.exiwave.assistant;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.function.Function;

/**
 * 6 Dec (owner: "Anthropic has no credits — if Anthropic fails it should pick the ChatGPT API"): Exi's main AI
 * provider with a backup. Every call goes to the main provider first; when it gives nothing (no credit, bad key,
 * quota, outage, timeout — the answerers turn all of those into "empty"), the same request goes to the backup.
 *
 * After a main-provider failure the main one is skipped for {@link #COOL_DOWN} so each Exi question doesn't wait
 * for a call that is going to fail again (an Exi question can take several rounds); after that it is tried again,
 * so topping up the Anthropic credit brings it back by itself, with no restart.
 *
 * Privacy: the backup gets exactly what the main provider would have got (see {@link AssistantAnswerer}).
 */
public class FallbackAnswerer implements AssistantAnswerer {
    private static final Logger log = LoggerFactory.getLogger(FallbackAnswerer.class);
    static final Duration COOL_DOWN = Duration.ofMinutes(5);

    private final AssistantAnswerer main;
    private final AssistantAnswerer backup;
    private final String backupName;
    private final Clock clock;
    private volatile Instant skipMainUntil = Instant.EPOCH;
    private volatile Instant lastBackupAt;

    public FallbackAnswerer(AssistantAnswerer main, AssistantAnswerer backup, String backupName, Clock clock) {
        this.main = main;
        this.backup = backup;
        this.backupName = backupName;
        this.clock = clock;
    }

    private <T> Optional<T> call(Function<AssistantAnswerer, Optional<T>> request) {
        Instant now = clock.instant();
        if (now.isAfter(skipMainUntil)) {
            Optional<T> r = request.apply(main);
            if (r.isPresent()) return r;
            skipMainUntil = now.plus(COOL_DOWN);
            log.warn("exi main AI provider failed ({}); using the backup ({}) for the next {} min",
                    main.status().lastError(), backupName, COOL_DOWN.toMinutes());
        }
        Optional<T> r = request.apply(backup);
        if (r.isPresent()) lastBackupAt = clock.instant();
        return r;
    }

    @Override public Optional<String> answer(AnswerContext ctx) { return call(a -> a.answer(ctx)); }
    @Override public Optional<Reply> complete(List<Map<String, Object>> messages, List<ToolSpec> tools) { return call(a -> a.complete(messages, tools)); }
    @Override public Optional<String> draft(List<Map<String, Object>> messages, int maxTokens) { return call(a -> a.draft(messages, maxTokens)); }
    @Override public boolean enabled() { return true; }

    /** Settings → Exi diagnostics: the model in use right now, and the main provider's last error (why it switched). */
    @Override public Status status() {
        Status m = main.status(), b = backup.status();
        boolean onBackup = clock.instant().isBefore(skipMainUntil);
        String model = onBackup ? b.model() + " (backup — " + m.model() + " is failing)" : m.model();
        Instant ok = latest(m.lastOkAt(), b.lastOkAt());
        return new Status(true, model, ok, m.lastErrorAt(), m.lastError());
    }

    /** True while the main provider is being skipped. Package-private for tests. */
    boolean usingBackup() { return clock.instant().isBefore(skipMainUntil); }
    Instant lastBackupAt() { return lastBackupAt; }

    private static Instant latest(Instant a, Instant b) { return a == null ? b : b == null ? a : (a.isAfter(b) ? a : b); }
}
