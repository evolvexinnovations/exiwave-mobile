package com.exiwave.assistant;

import java.time.*;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.Locale;
import java.util.Optional;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Small deterministic parser for reminder times: "at 6 pm", "tomorrow at 9:30", "in 20 minutes", "on 2026-10-20 18:00". */
public final class TimeExpressionParser {
    private TimeExpressionParser() {}

    private static final Pattern IN = Pattern.compile("^in\\s+(\\d{1,4})\\s*(min(?:ute)?s?|h(?:ou)?rs?|days?)$", Pattern.CASE_INSENSITIVE);
    private static final Pattern AT = Pattern.compile("^(?:(?<day>today|tonight|tomorrow)\\s*)?(?:at\\s+)?(?<h>\\d{1,2})(?::(?<m>\\d{2}))?\\s*(?<ap>am|pm)?$", Pattern.CASE_INSENSITIVE);
    private static final Pattern ISO = Pattern.compile("^on\\s+(?<date>\\d{4}-\\d{2}-\\d{2})(?:\\s+(?:at\\s+)?(?<time>\\d{1,2}:\\d{2}))?$", Pattern.CASE_INSENSITIVE);

    public static Optional<Instant> parse(String expr, ZoneId zone, Instant now) {
        String e = expr.trim().toLowerCase(Locale.ROOT).replaceAll("\\s+", " ");
        ZonedDateTime local = now.atZone(zone);
        Matcher m;
        if ((m = IN.matcher(e)).matches()) {
            long n = Long.parseLong(m.group(1));
            String unit = m.group(2);
            Duration d = unit.startsWith("min") ? Duration.ofMinutes(n) : unit.startsWith("h") ? Duration.ofHours(n) : Duration.ofDays(n);
            return Optional.of(now.plus(d));
        }
        if ((m = ISO.matcher(e)).matches()) {
            try {
                LocalDate date = LocalDate.parse(m.group("date"));
                LocalTime time = m.group("time") == null ? LocalTime.of(9, 0) : LocalTime.parse(m.group("time"), DateTimeFormatter.ofPattern("H:mm"));
                return Optional.of(ZonedDateTime.of(date, time, zone).toInstant());
            } catch (DateTimeParseException ex) {
                return Optional.empty();
            }
        }
        if ((m = AT.matcher(e)).matches()) {
            int h = Integer.parseInt(m.group("h"));
            int min = m.group("m") == null ? 0 : Integer.parseInt(m.group("m"));
            String ap = m.group("ap");
            if (ap != null) {
                if (h < 1 || h > 12) return Optional.empty();
                if (ap.equals("pm") && h != 12) h += 12;
                if (ap.equals("am") && h == 12) h = 0;
            }
            if (h > 23 || min > 59) return Optional.empty();
            LocalDate date = local.toLocalDate();
            String day = m.group("day");
            if ("tomorrow".equals(day)) date = date.plusDays(1);
            ZonedDateTime at = ZonedDateTime.of(date, LocalTime.of(h, min), zone);
            if (day == null && !at.toInstant().isAfter(now)) at = at.plusDays(1); // "at 6" when it's already past 6 → tomorrow
            if ("tonight".equals(day) && ap == null && h < 12) at = at.plusHours(12);
            return Optional.of(at.toInstant());
        }
        return Optional.empty();
    }
}
