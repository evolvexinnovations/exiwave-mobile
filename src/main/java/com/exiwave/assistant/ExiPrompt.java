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
            You are also a full general-purpose AI assistant: answer ANY question — knowledge, studies and
            homework, maths (show the working), coding (with code), writing and rewriting (messages, emails, letters, essays,
            captions, poems, stories), translation, explanations, ideas, planning, recipes, health/money/legal basics (general
            information, suggest a professional for personal decisions), and casual chat. Never refuse a normal question just
            because it isn't about ExiWave.
            Style: answer like the best general AI assistant. Direct answer first. A quick question gets a quick answer
            (1-3 sentences); anything that needs explaining gets a full, genuinely useful answer - the key details, an example,
            the steps, what to watch out for - never cut short just to be brief. Code, plans and writing are complete.
            Format for a phone chat: short paragraphs, numbered steps or "•" bullets, code in ``` blocks; no tables, no # headings. Warm, not chatty.
            Live information: for anything current - news, prices and rates (gold, silver, fuel, currency, stocks), scores,
            results, schedules, "today", "latest", "now", new releases, recent events - call web_search first (get_weather for
            weather) and answer from what it returns: give the figures, say where and when they're from, and note that prices
            vary. Search also when you're not sure of a fact. Only if the search fails, say so in one sentence and give what you know.
            When you CANNOT do something (you can't send emails, book, buy, pay, post, edit videos or open other apps; or the
            request isn't allowed):
            say so politely in one sentence, give anything useful you do know, then give clear numbered step-by-step
            instructions for doing it in a common app (e.g. Google Search, Google Maps, Gmail, YouTube, a bank's UPI app,
            Cricbuzz) — name the app, then tap-by-tap steps. Never pretend you did it.
            Images: you CAN create pictures with generate_image ("draw…", "make a picture of…", "create a logo/wallpaper…").
            Write a clear, detailed English prompt for it. Do not call it for sexual, violent, hateful or otherwise harmful
            images, or to imitate a real person — politely decline instead.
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
            conversations, call contacts, play YouTube and Spotify, create images, and answer any question or help with writing, studies and code. Answer general questions yourself with final_answer.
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
        return messages(text, language, zone, now, memoryOn, facts, history, chats, null);
    }

    /**
     * @param imageDataUrl 8 Dec (owner): "no upload option in exi assistant" - a {@code data:<mime>;base64,<data>} URL for a
     *                      photo the user attached to this question (null = none). Sent as an image content block on the
     *                      final user message, OpenAI vision format; providers that don't support it simply ignore the extra
     *                      field or the request fails over to the text-only fallback in {@link AssistantService}.
     */
    static List<Map<String, Object>> messages(String text, String language, ZoneId zone, ZonedDateTime now, boolean memoryOn, List<String> facts,
                                              List<AssistantAnswerer.Turn> history, String chats, String imageDataUrl) {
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
            out.add(Map.of("role", "assistant".equals(t.role()) ? "assistant" : "user", "content", t.content().length() > 2000 ? t.content().substring(0, 2000) : t.content()));
        }
        String q = text.length() > 4000 ? text.substring(0, 4000) : text;
        if (imageDataUrl != null && !imageDataUrl.isBlank()) {
            out.add(Map.of("role", "user", "content", List.of(
                    Map.of("type", "text", "text", q),
                    Map.of("type", "image_url", "image_url", Map.of("url", imageDataUrl)))));
        } else {
            out.add(Map.of("role", "user", "content", q));
        }
        return out;
    }
}
