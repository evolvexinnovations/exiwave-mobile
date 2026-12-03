package com.exiwave.assistant;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Deterministic, offline parser for the approved scope. Default provider; needs no credentials. */
public class RuleBasedIntentParser implements IntentParser {
    private static final Pattern CALL = Pattern.compile("^(?:please\\s+)?(?:call|ring|phone|dial)\\s+(?<who>.+?)(?:\\s+(?:on|with)\\s+(?<media>video|audio))?[.!]?$", Pattern.CASE_INSENSITIVE);
    private static final Pattern VIDEO_CALL = Pattern.compile("^(?:please\\s+)?(?:video\\s*call|facetime)\\s+(?<who>.+?)[.!]?$", Pattern.CASE_INSENSITIVE);
    // "add curd and milk to my shopping list" — also the usual speech-to-text slips: "so/too/two the list", "in/into my list".
    private static final Pattern ADD = Pattern.compile("^(?:(?:please|hey exi|exi)[,\\s]+)?(?:can you\\s+)?(?:add|put)\\s+(?<item>.+?)\\s+(?:to|on|in|into|so|too|two|tu|onto)\\s+(?:my\\s+|the\\s+)?(?:(?<list>[\\w ]+?)\\s+)?(?:shopping\\s+)?list[.!]?$", Pattern.CASE_INSENSITIVE);
    private static final Pattern REMIND = Pattern.compile("^(?:please\\s+)?remind\\s+me\\s+(?:to\\s+(?<task>.+?)\\s+)?(?<when>(?:at|in|on|tomorrow|today|tonight).+?)(?:\\s+to\\s+(?<task2>.+?))?[.!]?$", Pattern.CASE_INSENSITIVE);
    // "play X on/in YouTube", "play X youtube", "youtube play X", "can you play X on spotify", "open spotify and play X"
    private static final String LEAD = "^(?:(?:please|hey exi|exi)[,\\s]+)?(?:can you\\s+|could you\\s+|pls\\s+)?";
    private static final Pattern YT = Pattern.compile(LEAD + "(?:play|find|search(?:\\s+for)?|watch|put on)\\s+(?<q>.+?)\\s+(?:(?:on|in|from|using)\\s+)?youtube(?:\\s+please)?[.!?]*$", Pattern.CASE_INSENSITIVE);
    private static final Pattern YT_FIRST = Pattern.compile(LEAD + "(?:open\\s+)?youtube(?:\\s+and)?\\s+(?:play|search(?:\\s+for)?)\\s+(?<q>.+?)[.!?]*$", Pattern.CASE_INSENSITIVE);
    private static final Pattern SP = Pattern.compile(LEAD + "(?:play|find|search(?:\\s+for)?|put on)\\s+(?<q>.+?)\\s+(?:(?:on|in|from|using)\\s+)?spotify(?:\\s+please)?[.!?]*$", Pattern.CASE_INSENSITIVE);
    private static final Pattern SP_FIRST = Pattern.compile(LEAD + "(?:open\\s+)?spotify(?:\\s+and)?\\s+(?:play|search(?:\\s+for)?)\\s+(?<q>.+?)[.!?]*$", Pattern.CASE_INSENSITIVE);
    // "Play Orange movie songs", "put on some AR Rahman music", "play the Pushpa album" (no platform named) → YouTube.
    // QA TC-374's own example; before, it went to the model and failed whenever the model was unreachable (1 Dec).
    private static final Pattern MUSIC = Pattern.compile(LEAD + "(?:play|put on)\\s+(?:some\\s+)?(?<q>.+?\\s+(?:songs?|music|album|playlist|tracks?))(?:\\s+please)?[.!?]*$", Pattern.CASE_INSENSITIVE);
    private static final Pattern REMEMBER = Pattern.compile("^(?:please\\s+)?remember\\s+(?:that\\s+)?(?<fact>.+?)[.!]?$", Pattern.CASE_INSENSITIVE);

    @Override
    public Intent parse(String text, List<String> memory) {
        String t = text.trim().replaceFirst("^@exi[,:\\s]*", "").trim();
        Matcher m;
        if ((m = VIDEO_CALL.matcher(t)).matches()) return intent(Intent.Type.CALL_CONTACT, Map.of("who", m.group("who").trim(), "media", "VIDEO"));
        if ((m = CALL.matcher(t)).matches()) return intent(Intent.Type.CALL_CONTACT, Map.of("who", m.group("who").trim(), "media", "video".equalsIgnoreCase(m.group("media")) ? "VIDEO" : "AUDIO"));
        if ((m = ADD.matcher(t)).matches()) {
            Map<String, String> s = new LinkedHashMap<>();
            s.put("item", m.group("item").trim());
            // "the shopping list" is the default list, not a list called "shopping".
            String list = m.group("list") == null ? null : m.group("list").trim();
            if (list != null && !list.matches("(?i)(?:my\\s+|the\\s+)?shopping")) s.put("list", list);
            return intent(Intent.Type.ADD_SHOPPING_ITEM, s);
        }
        if ((m = REMIND.matcher(t)).matches()) {
            Map<String, String> s = new LinkedHashMap<>();
            s.put("when", m.group("when").trim());
            String task = m.group("task") != null ? m.group("task") : m.group("task2");
            s.put("task", task == null ? "Reminder" : task.trim());
            return intent(Intent.Type.CREATE_REMINDER, s);
        }
        if ((m = YT.matcher(t)).matches() || (m = YT_FIRST.matcher(t)).matches()) return intent(Intent.Type.SEARCH_YOUTUBE, Map.of("query", m.group("q").trim()));
        if ((m = SP.matcher(t)).matches() || (m = SP_FIRST.matcher(t)).matches()) return intent(Intent.Type.SEARCH_SPOTIFY, Map.of("query", m.group("q").trim()));
        if ((m = MUSIC.matcher(t)).matches()) return intent(Intent.Type.SEARCH_YOUTUBE, Map.of("query", m.group("q").trim()));
        if ((m = REMEMBER.matcher(t)).matches()) return intent(Intent.Type.REMEMBER, Map.of("fact", m.group("fact").trim()));
        return Intent.unsupported();
    }

    private static Intent intent(Intent.Type type, Map<String, String> slots) {
        return new Intent(type, slots, 0.9);
    }

    @Override
    public String name() { return "rules"; }
}
