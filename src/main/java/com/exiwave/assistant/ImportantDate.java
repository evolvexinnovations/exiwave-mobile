package com.exiwave.assistant;

import jakarta.persistence.*;

import java.time.Instant;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;

/**
 * A birthday / anniversary / other date the user asked Exi to remember. Calendar-date semantics:
 * month + day (+ optional year), never an instant, so timezones cannot shift it. Backed by yearly
 * reminders (see {@link ImportantDateService}) that fire at 09:00 in {@code timezone}.
 */
@Entity
@Table(name = "important_date")
public class ImportantDate {
    @Id private UUID id;
    @Column(name = "user_id", nullable = false) private UUID userId;
    @Column(nullable = false, length = 120) private String label;
    @Column(length = 60) private String relation;
    @Column(nullable = false) private int month;
    @Column(nullable = false) private int day;
    private Integer year;
    @Column(name = "remind_days_before", nullable = false, length = 64) private String remindDaysBefore = "0";
    @Column(nullable = false, length = 64) private String timezone;
    @Column(name = "created_at", nullable = false) private Instant createdAt;
    @Column(name = "updated_at", nullable = false) private Instant updatedAt;

    protected ImportantDate() {}
    public ImportantDate(UUID userId, String label, String relation, int month, int day, Integer year, List<Integer> remindDaysBefore, String timezone, Instant now) {
        this.id = UUID.randomUUID(); this.userId = userId; this.createdAt = now;
        set(label, relation, month, day, year, remindDaysBefore, timezone, now);
    }

    public void set(String label, String relation, int month, int day, Integer year, List<Integer> remindDaysBefore, String timezone, Instant now) {
        this.label = label; this.relation = relation; this.month = month; this.day = day; this.year = year;
        this.remindDaysBefore = csv(remindDaysBefore); this.timezone = timezone; this.updatedAt = now;
    }

    public UUID getId() { return id; }
    public UUID getUserId() { return userId; }
    public String getLabel() { return label; }
    public String getRelation() { return relation; }
    public int getMonth() { return month; }
    public int getDay() { return day; }
    public Integer getYear() { return year; }
    public String getTimezone() { return timezone; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }
    public List<Integer> remindDaysBefore() {
        return Arrays.stream(remindDaysBefore.split(",")).filter(s -> !s.isBlank()).map(Integer::parseInt).toList();
    }

    /** The date in {@code year}; Feb 29 falls back to Feb 28 in non-leap years. */
    public LocalDate in(int year) { return LocalDate.of(year, month, Math.min(day, YearMonth.of(year, month).lengthOfMonth())); }

    /** Next occurrence on or after {@code today}. */
    public LocalDate nextOccurrence(LocalDate today) {
        LocalDate d = in(today.getYear());
        return d.isBefore(today) ? in(today.getYear() + 1) : d;
    }

    static String csv(List<Integer> days) {
        List<Integer> clean = days == null || days.isEmpty() ? List.of(0) : days.stream().distinct().sorted().toList();
        return String.join(",", clean.stream().map(String::valueOf).toList());
    }
}
