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

    /** Asking for depth: explain / write / code / solve / plan / compare ... (English, plus common Telugu and Hindi). */
    private static final Pattern HARD = Pattern.compile(
            "\\b(explain|why|how does|how do|how to|difference between|compare|comparison|vs\\.?|versus|pros and cons|analy[sz]e|analysis|"
            + "essay|article|letter|email|story|poem|speech|resume|cv|cover letter|proposal|report|summary|summari[sz]e|"
            + "code|program|function|debug|error|sql|python|java|javascript|algorithm|"
            + "solve|calculate|equation|derive|prove|formula|maths?|"
            + "plan|strategy|itinerary|business|step by step|in detail|detailed|elaborate|"
            + "translate this|rewrite|improve this|"
            + "vivarinchu|enduku|ela|samajhao|kyun|kaise|vistar)\\b");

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
