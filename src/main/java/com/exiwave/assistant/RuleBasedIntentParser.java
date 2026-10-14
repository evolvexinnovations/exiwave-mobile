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
    private static final Pattern ADD = Pattern.compile("^(?:please\\s+)?(?:add|put)\\s+(?<item>.+?)\\s+(?:to|on)\\s+(?:my\\s+)?(?:(?<list>[\\w ]+?)\\s+)?(?:shopping\\s+)?list[.!]?$", Pattern.CASE_INSENSITIVE);
    private static final Pattern REMIND = Pattern.compile("^(?:please\\s+)?remind\\s+me\\s+(?:to\\s+(?<task>.+?)\\s+)?(?<when>(?:at|in|on|tomorrow|today|tonight).+?)(?:\\s+to\\s+(?<task2>.+?))?[.!]?$", Pattern.CASE_INSENSITIVE);
    private static final Pattern YT = Pattern.compile("^(?:please\\s+)?(?:play|find|search|watch)\\s+(?<q>.+?)\\s+on\\s+youtube[.!]?$", Pattern.CASE_INSENSITIVE);
    private static final Pattern SP = Pattern.compile("^(?:please\\s+)?(?:play|find|search)\\s+(?<q>.+?)\\s+on\\s+spotify[.!]?$", Pattern.CASE_INSENSITIVE);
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
            if (m.group("list") != null) s.put("list", m.group("list").trim());
            return intent(Intent.Type.ADD_SHOPPING_ITEM, s);
        }
        if ((m = REMIND.matcher(t)).matches()) {
            Map<String, String> s = new LinkedHashMap<>();
            s.put("when", m.group("when").trim());
            String task = m.group("task") != null ? m.group("task") : m.group("task2");
            s.put("task", task == null ? "Reminder" : task.trim());
            return intent(Intent.Type.CREATE_REMINDER, s);
        }
        if ((m = YT.matcher(t)).matches()) return intent(Intent.Type.SEARCH_YOUTUBE, Map.of("query", m.group("q").trim()));
        if ((m = SP.matcher(t)).matches()) return intent(Intent.Type.SEARCH_SPOTIFY, Map.of("query", m.group("q").trim()));
        if ((m = REMEMBER.matcher(t)).matches()) return intent(Intent.Type.REMEMBER, Map.of("fact", m.group("fact").trim()));
        return Intent.unsupported();
    }

    private static Intent intent(Intent.Type type, Map<String, String> slots) {
        return new Intent(type, slots, 0.9);
    }

    @Override
    public String name() { return "rules"; }
}
