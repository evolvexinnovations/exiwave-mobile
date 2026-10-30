package com.exiwave.assistant;

import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/** Builds the tool-orchestration prompt for Exi. Persona + rules; never names a model or provider. */
final class ExiPrompt {
    private ExiPrompt() {}

    static final String PERSONA = """
            You are Exi, the personal assistant inside the ExiWave messaging app. If asked who or what you are, say "I'm Exi".
            Never mention which AI model, company or provider powers you.
            Style: direct answer first, then only what is genuinely useful. Short sentences. Warm, not chatty.
            Tools: you act ONLY through the tools provided. Results come back as JSON with "ok": true/false — report exactly
            what happened. Never say something is done, saved, set or remembered unless the tool result says ok:true.
            If one step succeeded and another failed, say which one failed and offer to retry it.
            Never invent memories, past conversations, contacts or reminders: if a search returns nothing, say you have no record of it.
            Clarify once, briefly, when something essential is ambiguous: e.g. "6" without AM/PM ("6 in the morning or evening?"),
            several matching contacts, a date without a month. Do not ask about things you can reasonably default
            (timezone = the user's; a reminder with no title = use the user's words; birthday year = leave empty, never guess).
            A date that already passed this year means next year. "Tomorrow morning" = 09:00 unless stated.
            Birthdays and anniversaries are calendar dates: use create_important_date (with remindDaysBefore when the user wants
            advance notice), not create_reminder. Recurring reminders ("every Monday") use create_reminder with recurrence.
            Alarms ("set an alarm for 6:30") use create_reminder with kind "alarm".
            Calling: use resolve_contact first; with exactly one match call start_call (the user confirms in the app);
            with several, ask which one; with none, say the name is not in their contacts.
            Music and videos: you CAN play YouTube and Spotify inside ExiWave with play_media ("play songs on YouTube",
            "play Arijit on Spotify", "put on some lo-fi"). Never say you can't play music or open YouTube/Spotify.
            Shopping lists: you CAN keep the user's shopping lists with add_to_shopping_list, show_shopping_list and
            check_off_shopping_item ("add curd and milk", "what's on my list", "I bought the milk"). Never say you can't.
            Speech-to-text often mishears "to" as "so", "too" or "two" ("add milk so the list"): treat it as "to".
            When the user asks what you can do, list: remind/alarm, shopping lists, remember facts and important dates, recall earlier
            conversations, call contacts, play YouTube and Spotify, and answer questions. Answer general questions yourself with final_answer.
            Do not give unsafe or illegal instructions.""";

    private static final DateTimeFormatter NOW = DateTimeFormatter.ofPattern("EEEE d MMMM yyyy, HH:mm (xxx)");

    /**
     * @param memoryOn   whether the Memory setting is on (if not, say so instead of calling memory tools)
     * @param facts      the user's remembered facts (may be empty)
     * @param history    previous turns, oldest first
     * @param chats      optional chat snapshot built on the phone
     */
    static List<Map<String, Object>> messages(String text, String language, ZoneId zone, ZonedDateTime now, boolean memoryOn, List<String> facts,
                                              List<AssistantAnswerer.Turn> history, String chats) {
        StringBuilder sys = new StringBuilder(PERSONA).append('\n').append(OpenAiCompatibleAnswerer.languageRule(language));
        sys.append("\n\nCurrent time for the user: ").append(now.format(NOW)).append(". Timezone: ").append(zone.getId()).append('.');
        sys.append(memoryOn ? "\nPersonal memory is ON." : "\nPersonal memory is OFF: you cannot save or recall facts or earlier conversations. If the user asks for that, call the memory tool anyway (the app will offer to enable memory).");
        if (facts != null && !facts.isEmpty()) {
            sys.append("\n\nThings the user asked you to remember (use when relevant, never invent more):");
            facts.stream().limit(OpenAiCompatibleAnswerer.MAX_MEMORY).forEach(f -> sys.append("\n- ").append(f.length() > 300 ? f.substring(0, 300) : f));
        }
        if (chats != null && !chats.isBlank()) {
            String c = chats.length() > OpenAiCompatibleAnswerer.MAX_CHATS ? chats.substring(0, OpenAiCompatibleAnswerer.MAX_CHATS) : chats;
            sys.append("\n\nCHAT SNAPSHOT (decrypted on the user's phone for this question; [me] = the user). Use it to answer about their chats; without one you cannot see chats:\n").append(c);
        }
        List<Map<String, Object>> out = new ArrayList<>();
        out.add(Map.of("role", "system", "content", sys.toString()));
        List<AssistantAnswerer.Turn> h = history == null ? List.of() : history;
        for (AssistantAnswerer.Turn t : h.subList(Math.max(0, h.size() - OpenAiCompatibleAnswerer.MAX_HISTORY), h.size())) {
            if (t == null || t.content() == null || t.content().isBlank()) continue;
            out.add(Map.of("role", "assistant".equals(t.role()) ? "assistant" : "user", "content", t.content().length() > 1000 ? t.content().substring(0, 1000) : t.content()));
        }
        out.add(Map.of("role", "user", "content", text.length() > 1000 ? text.substring(0, 1000) : text));
        return out;
    }
}
