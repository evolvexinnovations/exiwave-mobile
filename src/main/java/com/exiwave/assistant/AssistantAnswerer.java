package com.exiwave.assistant;

import java.util.List;
import java.util.Optional;

/**
 * Free-form question answering for @Exi. Separate from {@link IntentParser} (which only classifies
 * actionable commands): this is the conversational "answer my question" path.
 *
 * Privacy posture: the model is given ONLY (a) the question, (b) the user's own @Exi conversation
 * turns that the app sends along, (c) the facts the user explicitly asked @Exi to remember (the
 * Memory feature, which they can switch off and edit), and (d) the app language. Never their chats
 * with other people, contacts, media or files.
 */
public interface AssistantAnswerer {
    record Turn(String role, String content) {}

    /**
     * @param question  what the user just typed
     * @param language  BCP-47-ish app language ("en", "te", "ta", "hi"); null = follow the user's text
     * @param memory    facts the user asked @Exi to remember (may be empty)
     * @param history   previous @Exi turns, oldest first (may be empty)
     */
    record AnswerContext(String question, String language, List<String> memory, List<Turn> history) {
        public static AnswerContext of(String question) { return new AnswerContext(question, null, List.of(), List.of()); }
    }

    Optional<String> answer(AnswerContext ctx);

    default Optional<String> answer(String question) { return answer(AnswerContext.of(question)); }

    /** Whether a real AI provider is wired (so the UI/telemetry can tell Q&A from the rules fallback). */
    default boolean enabled() { return true; }
}
