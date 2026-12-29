package com.exiwave.assistant;

import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * 11 Dec (owner: "route harder questions to a bigger model"): which Exi questions deserve the bigger, slower, more
 * expensive model. Quick things - greetings, reminders, calls, music, a fact, a price - stay on the small fast one;
 * explanations, writing, code, maths, planning, comparisons and long or multi-part questions go to the big one.
 * Pure and deterministic, so it's unit-tested and costs nothing to run.
 */
final class QuestionRouter {
    private QuestionRouter() {}

    /**
     * Asking for depth: explain / write a long piece / code / solve / itinerary / compare / in detail (English, plus
     * Telugu, Tamil and Hindi "explain"). 29 Dec (owner: "least billing but effective"): everyday words that were here
     * sent casual chat to the dear model - "ela" / "kaise" / "kyun" / "enduku" ("Nuvvu ela unnav mawa", "Tum kaise ho
     * bhai"), "how to" / "why" ("how to make tea"), "vs" (match scores), "calculate", "plan" ("data plan"), "business",
     * "email", "error", "function" - so they're gone: the small model answers those well.
     */
    private static final Pattern HARD = Pattern.compile(
            "\\b(explain|explanation|difference between|compare|comparison|versus|pros and cons|analy[sz]e|analysis|"
            + "essay|article|letter|story|poem|speech|resume|cv|cover letter|proposal|report|summari[sz]e|"
            + "code|program|debug|sql|python|java|javascript|typescript|algorithm|"
            + "solve|equation|derive|prove|formula|maths?|"
            + "strategy|itinerary|business plan|step by step|in detail|detailed|elaborate|"
            + "rewrite|improve this|"
            + "vivarinchu|vivaramga|vistar se|vistaar|samjhao|vilakku|vilakkam)\\b");

    static boolean isHard(String question) {
        if (question == null) return false;
        String q = question.trim().toLowerCase(Locale.ROOT);
        if (q.isEmpty()) return false;
        if (q.length() >= 240) return true;                                   // a long, detailed ask
        if (q.chars().filter(c -> c == '?').count() >= 2) return true;      // several questions at once
        if (q.split("\\s+").length < 4) return false;                        // "hi", "call mom", "gold rate"
        return HARD.matcher(q).find();
    }

    /** The newest thing the user typed in an Exi conversation (the last "user" message). */
    @SuppressWarnings("unchecked")
    static String lastUserText(List<Map<String, Object>> messages) {
        if (messages == null) return null;
        for (int i = messages.size() - 1; i >= 0; i--) {
            Map<String, Object> m = messages.get(i);
            if (!"user".equals(m.get("role"))) continue;
            Object c = m.get("content");
            if (c instanceof String s) return s.startsWith("Tool budget exhausted") ? null : s;
            if (c instanceof List<?> parts) {
                for (Object p : parts) if (p instanceof Map<?, ?> pm && "text".equals(pm.get("type"))) return String.valueOf(pm.get("text"));
            }
            return null;
        }
        return null;
    }
}
