package com.exiwave.connect.conversation;

import java.text.Normalizer;
import java.util.*;

/**
 * Decides whether a customer's chat message starts a conversation workflow. Pure and deterministic.
 * <ul>
 *   <li>Greeting: the WHOLE message is a greeting phrase, optionally followed by one filler word ("hi there",
 *       "hello team"). "Hi, where is my order 123?" is not a greeting — it is a request.</li>
 *   <li>Keyword: EXACT (whole message), WHOLE_WORD (keyword appears as whole words) or STARTS_WITH.</li>
 * </ul>
 * Matching ignores case, accents, punctuation, emoji and repeated spaces.
 */
public final class TriggerMatcher {
    public static final List<String> DEFAULT_GREETINGS = List.of("hi", "hello", "hey", "hii", "hai", "hlo", "helo", "namaste", "namaskar", "vanakkam", "start",
            "good morning", "good afternoon", "good evening");
    /** Reserved commands that always reopen the business's main menu. */
    public static final Set<String> MENU_COMMANDS = Set.of("menu", "main menu", "0", "home");
    private static final Set<String> FILLERS = Set.of("there", "team", "sir", "madam", "mam", "maam", "ji", "everyone", "all", "friend", "friends", "again", "bro");

    private TriggerMatcher() {}

    /** lower-case, accents removed, anything but letters/digits → space, spaces collapsed. Keeps Indic scripts. */
    public static String normalize(String s) {
        if (s == null) return "";
        String n = Normalizer.normalize(s, Normalizer.Form.NFKD).replaceAll("(?<=\\p{IsLatin})\\p{M}+", "");
        StringBuilder sb = new StringBuilder(n.length());
        n.toLowerCase(Locale.ROOT).codePoints().forEach(cp -> sb.appendCodePoint(Character.isLetterOrDigit(cp) || Character.getType(cp) == Character.NON_SPACING_MARK
                || Character.getType(cp) == Character.COMBINING_SPACING_MARK ? cp : ' '));
        return sb.toString().trim().replaceAll("\\s+", " ");
    }

    public static boolean isMenuCommand(String text) { return MENU_COMMANDS.contains(normalize(text)); }

    public static boolean isGreeting(String text, List<String> configured) {
        String msg = normalize(text);
        if (msg.isEmpty() || msg.length() > 60) return false;
        List<String> phrases = configured == null || configured.isEmpty() ? DEFAULT_GREETINGS : configured;
        for (String p : phrases) {
            String g = normalize(p);
            if (g.isEmpty()) continue;
            if (msg.equals(g) || squash(msg).equals(g)) return true;
            if (msg.startsWith(g + " ")) {
                String rest = msg.substring(g.length() + 1);
                if (!rest.contains(" ") && FILLERS.contains(rest)) return true;
            }
        }
        return false;
    }

    /** The configured keyword that matched, or null. */
    public static String keyword(String text, List<String> keywords, String mode) {
        String msg = normalize(text);
        if (msg.isEmpty() || keywords == null) return null;
        String m = mode == null ? "WHOLE_WORD" : mode;
        for (String k : keywords) {
            String kw = normalize(k);
            if (kw.isEmpty()) continue;
            boolean hit = switch (m) {
                case "EXACT" -> msg.equals(kw);
                case "STARTS_WITH" -> msg.equals(kw) || msg.startsWith(kw + " ");
                default -> (" " + msg + " ").contains(" " + kw + " ");
            };
            if (hit) return k;
        }
        return null;
    }

    /** "hiiii" → "hii", "helloooo" → "hello": repeated trailing letters are a common greeting style. */
    private static String squash(String s) { return s.replaceAll("(.)\\1{2,}$", "$1$1").replaceAll("(o)\\1+$", "$1"); }
}
