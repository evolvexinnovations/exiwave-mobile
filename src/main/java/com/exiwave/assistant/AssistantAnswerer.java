package com.exiwave.assistant;

import java.util.List;
import java.util.Optional;

/**
 * Free-form question answering for @Exi. Separate from {@link IntentParser} (which only classifies
 * actionable commands): this is the conversational "answer my question" path.
 *
 * Privacy posture: the model is given ONLY (a) the question, (b) the user's own @Exi conversation
 * turns that the app sends along, (c) the facts the user explicitly asked @Exi to remember (the
 * Memory feature, which they can switch off and edit), (d) the app language, and (e) an optional
 * chat snapshot the APP builds on the phone (chats are end-to-end encrypted, so the server never has
 * them; the app decrypts locally and sends only the excerpt relevant to this question, when the user
 * has "Exi can read my chats" on). The snapshot is never stored server-side.
 */
public interface AssistantAnswerer {
    record Turn(String role, String content) {}

    /**
     * @param question  what the user just typed
     * @param language  BCP-47-ish app language ("en", "te", "ta", "hi"); null = follow the user's text
     * @param memory    facts the user asked @Exi to remember (may be empty)
     * @param history   previous @Exi turns, oldest first (may be empty)
     * @param chats     chat snapshot built on the phone for this question (null/blank = none shared)
     */
    record AnswerContext(String question, String language, List<String> memory, List<Turn> history, String chats) {
        public AnswerContext(String question, String language, List<String> memory, List<Turn> history) { this(question, language, memory, history, null); }
        public static AnswerContext of(String question) { return new AnswerContext(question, null, List.of(), List.of(), null); }
    }

    Optional<String> answer(AnswerContext ctx);

    default Optional<String> answer(String question) { return answer(AnswerContext.of(question)); }

    /** Whether a real AI provider is wired (so the UI/telemetry can tell Q&A from the rules fallback). */
    default boolean enabled() { return true; }

    /** Diagnostics for Settings → Exi: is a provider configured, which model, what went wrong last time. */
    record Status(boolean enabled, String model, java.time.Instant lastOkAt, java.time.Instant lastErrorAt, String lastError) {}
    default Status status() { return new Status(enabled(), null, null, null, null); }
}
