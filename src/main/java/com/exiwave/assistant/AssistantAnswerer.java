package com.exiwave.assistant;

import java.util.Optional;

/**
 * Free-form question answering for @Exi. Separate from {@link IntentParser} (which only classifies
 * actionable commands): this is the conversational "answer my question" path. It is given ONLY the
 * question the user typed to the assistant — never their chats, contacts or files — so turning it on
 * does not expose private message content to the AI provider. Returns empty when no provider is
 * configured or the call fails, so the assistant falls back to its capabilities reply.
 */
public interface AssistantAnswerer {
    Optional<String> answer(String question);

    /** Whether a real AI provider is wired (so the UI/telemetry can tell Q&A from the rules fallback). */
    default boolean enabled() { return true; }
}
