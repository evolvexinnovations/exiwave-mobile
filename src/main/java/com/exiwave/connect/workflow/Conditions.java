package com.exiwave.connect.workflow;

import java.math.BigDecimal;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

/** Pure evaluation of CONDITION and VALIDATE nodes (no side effects; unit-tested). */
public final class Conditions {
    private Conditions() {}

    public static boolean evaluate(List<Map<String, Object>> conditions, String match, Map<String, Object> ctx) {
        if (conditions == null || conditions.isEmpty()) return false;
        boolean any = "ANY".equalsIgnoreCase(match);
        for (Map<String, Object> c : conditions) {
            boolean r = one(c, ctx);
            if (any && r) return true;
            if (!any && !r) return false;
        }
        return !any;
    }

    static boolean one(Map<String, Object> c, Map<String, Object> ctx) {
        String field = String.valueOf(c.getOrDefault("field", "")).replaceAll("^\\{\\{\\s*|\\s*}}$", "");
        String op = String.valueOf(c.getOrDefault("op", "EQ")).toUpperCase();
        Object left = Templates.lookup(ctx, field);
        Object right = Templates.resolve(c.get("value"), ctx);
        return switch (op) {
            case "EXISTS" -> !empty(left);
            case "NOT_EXISTS" -> empty(left);
            case "EQ" -> eq(left, right);
            case "NEQ" -> !eq(left, right);
            case "GT" -> cmp(left, right) > 0;
            case "GTE" -> cmp(left, right) >= 0;
            case "LT" -> cmp(left, right) < 0 && !empty(left);
            case "LTE" -> cmp(left, right) <= 0 && !empty(left);
            case "CONTAINS" -> left instanceof Collection<?> col ? col.stream().anyMatch(o -> eq(o, right))
                    : left != null && right != null && String.valueOf(left).toLowerCase().contains(String.valueOf(right).toLowerCase());
            default -> false;
        };
    }

    static boolean empty(Object v) {
        return v == null || (v instanceof String s && s.isBlank()) || (v instanceof Collection<?> c && c.isEmpty()) || (v instanceof Map<?, ?> m && m.isEmpty());
    }

    static boolean eq(Object a, Object b) {
        if (a == null || b == null) return empty(a) && empty(b);
        BigDecimal x = num(a), y = num(b);
        if (x != null && y != null) return x.compareTo(y) == 0;
        if (a instanceof Boolean || b instanceof Boolean) return String.valueOf(a).equalsIgnoreCase(String.valueOf(b));
        return String.valueOf(a).equals(String.valueOf(b));
    }

    /** Numeric when both sides are numbers, otherwise lexical. Null sorts first. */
    static int cmp(Object a, Object b) {
        if (a == null) return b == null ? 0 : -1;
        if (b == null) return 1;
        BigDecimal x = num(a), y = num(b);
        if (x != null && y != null) return x.compareTo(y);
        return String.valueOf(a).compareTo(String.valueOf(b));
    }

    static BigDecimal num(Object o) {
        if (o instanceof Number n) return new BigDecimal(n.toString());
        if (o instanceof String s && s.matches("-?\\d{1,18}(\\.\\d{1,10})?")) return new BigDecimal(s);
        return null;
    }

    /** VALIDATE: rules = [{ field, required, pattern, maxLength }]. Returns human-readable errors. */
    public static List<String> validate(List<Map<String, Object>> rules, Map<String, Object> ctx) {
        java.util.ArrayList<String> errors = new java.util.ArrayList<>();
        if (rules == null) return errors;
        for (Map<String, Object> r : rules) {
            String field = String.valueOf(r.getOrDefault("field", "")).replaceAll("^\\{\\{\\s*|\\s*}}$", "");
            String name = field.contains(".") ? field.substring(field.lastIndexOf('.') + 1) : field;
            Object v = Templates.lookup(ctx, field);
            if (Boolean.TRUE.equals(r.get("required")) || "true".equals(String.valueOf(r.get("required")))) {
                if (empty(v)) { errors.add(name + " is required"); continue; }
            }
            if (v == null) continue;
            String s = String.valueOf(v);
            Object pattern = r.get("pattern");
            if (pattern instanceof String p && !p.isBlank()) {
                try {
                    if (p.length() > 200 || !Pattern.compile(p).matcher(new Bounded(s.length() > 1000 ? s.substring(0, 1000) : s)).matches()) errors.add(name + " has an invalid format");
                } catch (RuntimeException e) {
                    errors.add(name + ": rule pattern is invalid");
                }
            }
            Object max = r.get("maxLength");
            if (max != null && num(max) != null && s.length() > num(max).intValue()) errors.add(name + " is too long");
        }
        return errors;
    }

    /** CharSequence that aborts catastrophic backtracking (ReDoS) after a fixed amount of work. */
    static final class Bounded implements CharSequence {
        private final String s;
        private final int[] budget;
        Bounded(String s) { this(s, new int[]{2_000_000}); }
        private Bounded(String s, int[] budget) { this.s = s; this.budget = budget; }
        @Override public int length() { return s.length(); }
        @Override public char charAt(int i) {
            if (--budget[0] < 0) throw new IllegalStateException("pattern too expensive");
            return s.charAt(i);
        }
        @Override public CharSequence subSequence(int a, int b) { return new Bounded(s.substring(a, b), budget); }
        @Override public String toString() { return s; }
    }
}
