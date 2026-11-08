package com.exiwave.connect.workflow;

import java.time.*;
import java.util.*;
import java.util.stream.Collectors;

/**
 * A calendar schedule: a time of day on some days of the week, in the shop's time zone (default India time). Stored on
 * the workflow as "HH:mm DAYS ZONE" so the engine can work out the next run without reading the definition.
 */
public record ScheduleRule(LocalTime time, EnumSet<DayOfWeek> days, ZoneId zone) {
    public static final ZoneId INDIA = ZoneId.of("Asia/Kolkata");
    private static final List<String> NAMES = List.of("MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN");

    /** From the trigger's config ({@code time}, {@code days}, optional {@code timeZone}); empty when it has no time. */
    public static Optional<ScheduleRule> fromConfig(Map<String, Object> cfg) {
        Object t = cfg == null ? null : cfg.get("time");
        if (t == null || String.valueOf(t).isBlank()) return Optional.empty();
        LocalTime time = parseTime(String.valueOf(t)).orElseThrow(() -> new IllegalArgumentException("Time must look like 09:00 or 18:30."));
        EnumSet<DayOfWeek> days = parseDays(cfg.get("days"));
        ZoneId zone = INDIA;
        Object z = cfg.get("timeZone");
        if (z != null && !String.valueOf(z).isBlank()) {
            try { zone = ZoneId.of(String.valueOf(z).trim()); } catch (DateTimeException e) { throw new IllegalArgumentException("Unknown time zone."); }
        }
        return Optional.of(new ScheduleRule(time, days, zone));
    }

    static Optional<LocalTime> parseTime(String s) {
        String v = s.trim();
        if (!v.matches("([01]?\\d|2[0-3]):[0-5]\\d")) return Optional.empty();
        String[] p = v.split(":");
        return Optional.of(LocalTime.of(Integer.parseInt(p[0]), Integer.parseInt(p[1])));
    }

    /** MON … SUN (any case, also full names); nothing chosen = every day. */
    static EnumSet<DayOfWeek> parseDays(Object v) {
        EnumSet<DayOfWeek> out = EnumSet.noneOf(DayOfWeek.class);
        if (v instanceof Collection<?> c) for (Object o : c) out.add(day(String.valueOf(o)));
        else if (v instanceof String s && !s.isBlank()) for (String o : s.split("[,\\s]+")) if (!o.isBlank()) out.add(day(o));
        return out.isEmpty() ? EnumSet.allOf(DayOfWeek.class) : out;
    }

    private static DayOfWeek day(String s) {
        String k = s.trim().toUpperCase(Locale.ROOT);
        for (int i = 0; i < 7; i++) if (k.startsWith(NAMES.get(i))) return DayOfWeek.of(i + 1);
        throw new IllegalArgumentException("Unknown day \"" + s + "\". Use MON, TUE, WED, THU, FRI, SAT or SUN.");
    }

    /** The first run strictly after {@code after}. */
    public Instant next(Instant after) {
        ZonedDateTime local = after.atZone(zone);
        for (int i = 0; i <= 8; i++) {
            LocalDate d = local.toLocalDate().plusDays(i);
            if (!days.contains(d.getDayOfWeek())) continue;
            Instant at = ZonedDateTime.of(d, time, zone).toInstant();   // a gap (DST) moves forward automatically
            if (at.isAfter(after)) return at;
        }
        throw new IllegalStateException("no next run");   // unreachable: at least one day is chosen
    }

    public String encode() {
        return String.format("%02d:%02d %s %s", time.getHour(), time.getMinute(),
                days.stream().map(d -> NAMES.get(d.getValue() - 1)).collect(Collectors.joining(",")), zone.getId());
    }

    public static ScheduleRule decode(String s) {
        String[] p = s.trim().split(" ");
        return new ScheduleRule(parseTime(p[0]).orElseThrow(), parseDays(p[1]), ZoneId.of(p[2]));
    }

    /** "Every day at 9:00 am" / "Mon, Wed at 6:30 pm" — for people, not machines. */
    public String describe() {
        String t = time.format(java.time.format.DateTimeFormatter.ofPattern("h:mm a", Locale.ENGLISH)).toLowerCase(Locale.ROOT);
        String when = days.size() == 7 ? "Every day" : days.equals(EnumSet.range(DayOfWeek.MONDAY, DayOfWeek.SATURDAY)) ? "Monday to Saturday"
                : days.stream().map(d -> NAMES.get(d.getValue() - 1).charAt(0) + NAMES.get(d.getValue() - 1).substring(1).toLowerCase(Locale.ROOT)).collect(Collectors.joining(", "));
        return when + " at " + t + (zone.equals(INDIA) ? " (India time)" : " (" + zone.getId() + ")");
    }
}
