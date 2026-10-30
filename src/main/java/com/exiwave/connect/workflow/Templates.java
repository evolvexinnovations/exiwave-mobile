package com.exiwave.connect.workflow;

import java.math.BigDecimal;
import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Safe placeholder resolution — the only "expression language" workflows have. {@code {{a.b.c}}} looks
 * up a dotted path in the execution context (input, vars, nodes.&lt;id&gt;.output, request, execution,
 * workflow). No method calls, no arithmetic, no code: workflow authors cannot run code on the server.
 */
public final class Templates {
    private static final Pattern PLACEHOLDER = Pattern.compile("\\{\\{\\s*([A-Za-z0-9_.\\-\\[\\]]{1,200})\\s*}}");
    private static final int MAX_OUTPUT = 20_000;

    private Templates() {}

    /** A string that is exactly one placeholder returns the raw value (object, number…); otherwise interpolates. */
    public static Object resolve(Object template, Map<String, Object> ctx) {
        if (template instanceof String s) {
            Matcher whole = PLACEHOLDER.matcher(s.trim());
            if (whole.matches()) return lookup(ctx, whole.group(1));
            return interpolate(s, ctx);
        }
        if (template instanceof Map<?, ?> m) {
            Map<String, Object> out = new LinkedHashMap<>();
            m.forEach((k, v) -> out.put(String.valueOf(k), resolve(v, ctx)));
            return out;
        }
        if (template instanceof List<?> l) {
            List<Object> out = new ArrayList<>();
            for (Object o : l) out.add(resolve(o, ctx));
            return out;
        }
        return template;
    }

    public static String interpolate(String s, Map<String, Object> ctx) {
        if (s == null) return null;
        Matcher m = PLACEHOLDER.matcher(s);
        StringBuilder sb = new StringBuilder();
        while (m.find()) {
            Object v = lookup(ctx, m.group(1));
            m.appendReplacement(sb, Matcher.quoteReplacement(v == null ? "" : stringify(v)));
            if (sb.length() > MAX_OUTPUT) break;
        }
        m.appendTail(sb);
        return sb.length() > MAX_OUTPUT ? sb.substring(0, MAX_OUTPUT) : sb.toString();
    }

    /** Like {@link #interpolate} but every inserted value is URL-encoded, so a value can never change a link's host or path. */
    public static String interpolateUrl(String s, Map<String, Object> ctx) {
        if (s == null) return null;
        Matcher m = PLACEHOLDER.matcher(s);
        StringBuilder sb = new StringBuilder();
        while (m.find()) {
            Object v = lookup(ctx, m.group(1));
            String enc = v == null ? "" : java.net.URLEncoder.encode(stringify(v), java.nio.charset.StandardCharsets.UTF_8).replace("+", "%20");
            m.appendReplacement(sb, Matcher.quoteReplacement(enc));
            if (sb.length() > 2000) break;
        }
        m.appendTail(sb);
        return sb.toString();
    }

    public static String str(Object template, Map<String, Object> ctx) {
        Object v = resolve(template, ctx);
        return v == null ? null : stringify(v);
    }

    /** Dotted path lookup; list indexes as {@code items.0.name}. Missing → null. */
    public static Object lookup(Map<String, Object> ctx, String path) {
        Object cur = ctx;
        for (String part : path.replace("[", ".").replace("]", "").split("\\.")) {
            if (part.isEmpty()) continue;
            if (cur instanceof Map<?, ?> m) cur = m.get(part);
            else if (cur instanceof List<?> l && part.chars().allMatch(Character::isDigit)) {
                int i = Integer.parseInt(part);
                cur = i < l.size() ? l.get(i) : null;
            } else return null;
            if (cur == null) return null;
        }
        return cur;
    }

    static String stringify(Object v) {
        if (v instanceof String s) return s;
        if (v instanceof Double d && d == Math.rint(d) && !Double.isInfinite(d)) return BigDecimal.valueOf(d).toBigInteger().toString();
        if (v instanceof Map || v instanceof List) {
            try {
                return JSON.writeValueAsString(v);
            } catch (Exception e) {
                return String.valueOf(v);
            }
        }
        return String.valueOf(v);
    }

    private static final com.fasterxml.jackson.databind.ObjectMapper JSON = new com.fasterxml.jackson.databind.ObjectMapper();
}
