package com.exiwave.connect.inbox;

import java.time.*;
import java.util.*;

/**
 * Working hours used for SLA clocks: the clock only runs on working days between start and end, in the business's time
 * zone (a chat that arrives at 8 pm on Saturday with a 30-minute first-response SLA is due 9:30 am on Monday). Pure.
 */
public record BusinessHours(Set<DayOfWeek> days, LocalTime start, LocalTime end, ZoneId zone) {
    public static final BusinessHours ALWAYS = new BusinessHours(EnumSet.allOf(DayOfWeek.class), LocalTime.MIDNIGHT, LocalTime.MAX, ZoneId.of("UTC"));

    public BusinessHours {
        if (days == null || days.isEmpty()) throw new IllegalArgumentException("Choose at least one working day.");
        if (!end.isAfter(start)) throw new IllegalArgumentException("The working day must end after it starts.");
    }

    /** "MON,TUE", "09:00", "18:00" (or "24:00"), "Asia/Kolkata". Throws IllegalArgumentException with a plain reason. */
    public static BusinessHours parse(String days, String start, String end, String zone) {
        Set<DayOfWeek> d = EnumSet.noneOf(DayOfWeek.class);
        for (String s : (days == null ? "" : days).split(",")) {
            String t = s.trim().toUpperCase(Locale.ROOT);
            if (t.isEmpty()) continue;
            DayOfWeek match = null;
            for (DayOfWeek w : DayOfWeek.values()) if (w.name().startsWith(t) && t.length() >= 3) match = w;
            if (match == null) throw new IllegalArgumentException("Unknown day: " + s);
            d.add(match);
        }
        ZoneId z;
        try { z = ZoneId.of(zone == null || zone.isBlank() ? "Asia/Kolkata" : zone.trim()); } catch (DateTimeException e) { throw new IllegalArgumentException("Unknown time zone: " + zone); }
        return new BusinessHours(d, time(start), "24:00".equals(end == null ? "" : end.trim()) ? LocalTime.MAX : time(end), z);
    }

    private static LocalTime time(String s) {
        try { return LocalTime.parse(s == null ? "" : s.trim()); } catch (DateTimeException e) { throw new IllegalArgumentException("Times look like 09:00 or 18:30."); }
    }

    /** The instant that lies {@code minutes} of working time after {@code from}. */
    public Instant plusWorkingMinutes(Instant from, long minutes) {
        if (minutes <= 0) return from;
        ZonedDateTime t = from.atZone(zone);
        long left = minutes * 60;
        for (int guard = 0; guard < 800; guard++) {
            LocalDate day = t.toLocalDate();
            if (days.contains(day.getDayOfWeek())) {
                ZonedDateTime open = day.atTime(start).atZone(zone);
                ZonedDateTime close = end.equals(LocalTime.MAX) ? day.plusDays(1).atStartOfDay(zone) : day.atTime(end).atZone(zone);
                if (t.isBefore(open)) t = open;
                if (t.isBefore(close)) {
                    long avail = Duration.between(t, close).getSeconds();
                    if (left <= avail) return t.plusSeconds(left).toInstant();
                    left -= avail;
                }
            }
            t = day.plusDays(1).atStartOfDay(zone);
        }
        throw new IllegalStateException("working hours too sparse");
    }

    /** Working minutes between two instants (0 when b is before a). */
    public long workingMinutesBetween(Instant a, Instant b) {
        if (!b.isAfter(a)) return 0;
        ZonedDateTime t = a.atZone(zone);
        ZonedDateTime stop = b.atZone(zone);
        long secs = 0;
        for (int guard = 0; guard < 4000 && t.isBefore(stop); guard++) {
            LocalDate day = t.toLocalDate();
            ZonedDateTime next = day.plusDays(1).atStartOfDay(zone);
            if (days.contains(day.getDayOfWeek())) {
                ZonedDateTime open = day.atTime(start).atZone(zone);
                ZonedDateTime close = end.equals(LocalTime.MAX) ? next : day.atTime(end).atZone(zone);
                ZonedDateTime from = t.isBefore(open) ? open : t;
                ZonedDateTime to = stop.isBefore(close) ? stop : close;
                if (to.isAfter(from)) secs += Duration.between(from, to).getSeconds();
            }
            t = next;
        }
        return secs / 60;
    }

    /** Is the business open at this instant? */
    public boolean openAt(Instant i) {
        ZonedDateTime t = i.atZone(zone);
        if (!days.contains(t.getDayOfWeek())) return false;
        LocalTime lt = t.toLocalTime();
        return !lt.isBefore(start) && (end.equals(LocalTime.MAX) || lt.isBefore(end));
    }
}
