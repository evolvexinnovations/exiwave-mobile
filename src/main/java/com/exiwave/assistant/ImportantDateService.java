package com.exiwave.assistant;

import com.exiwave.common.error.ApiException;
import com.exiwave.common.lifecycle.AccountDataEraser;
import com.exiwave.common.lifecycle.AccountDataExporter;
import com.exiwave.lists.ListDtos;
import com.exiwave.lists.Reminder;
import com.exiwave.lists.ReminderService;
import jakarta.validation.constraints.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.*;
import java.util.*;

/**
 * Birthdays and other important dates. Each date is stored as a calendar date and backed by one
 * YEARLY reminder per "days before" offset, due at {@value #HOUR}:00 in the user's timezone, so the
 * ordinary reminder sweep delivers the push and rolls the reminder to next year. Editing rebuilds the
 * reminders; deleting cancels them. The user sees exactly what was persisted.
 */
@Service
public class ImportantDateService implements AccountDataEraser, AccountDataExporter {
    static final int HOUR = 9;
    private static final int MAX_DATES = 200, MAX_OFFSETS = 5;

    public record DateRequest(@NotBlank @Size(max = 120) String label, @Size(max = 60) String relation,
                              @Min(1) @Max(12) int month, @Min(1) @Max(31) int day, @Min(1900) @Max(2100) Integer year,
                              @Size(max = MAX_OFFSETS) List<@Min(0) @Max(365) Integer> remindDaysBefore, @NotBlank @Size(max = 64) String timezone) {}
    public record DateView(UUID id, String label, String relation, int month, int day, Integer year, List<Integer> remindDaysBefore,
                           LocalDate nextOccurrence, String timezone, List<ListDtos.ReminderView> reminders, Instant createdAt, Instant updatedAt) {}

    private final ImportantDateRepository dates;
    private final ReminderService reminders;
    private final Clock clock;

    public ImportantDateService(ImportantDateRepository dates, ReminderService reminders, Clock clock) {
        this.dates = dates;
        this.reminders = reminders;
        this.clock = clock;
    }

    @Transactional
    public DateView create(UUID userId, DateRequest req) {
        ZoneId zone = validate(req);
        if (dates.countByUserId(userId) >= MAX_DATES) throw ApiException.badRequest("Important-date limit reached.");
        ImportantDate d = dates.save(new ImportantDate(userId, req.label().trim(), blankToNull(req.relation()), req.month(), req.day(), req.year(),
                req.remindDaysBefore(), zone.getId(), clock.instant()));
        schedule(userId, d, zone);
        return view(d);
    }

    @Transactional
    public DateView update(UUID userId, UUID id, DateRequest req) {
        ZoneId zone = validate(req);
        ImportantDate d = dates.findByIdAndUserId(id, userId).orElseThrow(() -> ApiException.notFound("Important date"));
        d.set(req.label().trim(), blankToNull(req.relation()), req.month(), req.day(), req.year(), req.remindDaysBefore(), zone.getId(), clock.instant());
        dates.save(d);
        reminders.cancelForImportantDate(userId, d.getId());
        schedule(userId, d, zone);
        return view(d);
    }

    @Transactional
    public void delete(UUID userId, UUID id) {
        ImportantDate d = dates.findByIdAndUserId(id, userId).orElseThrow(() -> ApiException.notFound("Important date"));
        reminders.cancelForImportantDate(userId, d.getId());
        dates.delete(d);
    }

    @Transactional(readOnly = true)
    public List<DateView> list(UUID userId) {
        LocalDate today = LocalDate.now(clock);
        return dates.findByUserIdOrderByMonthAscDayAsc(userId).stream().map(this::view)
                .sorted(Comparator.comparing(v -> v.nextOccurrence() == null ? today : v.nextOccurrence())).toList();
    }

    @Transactional(readOnly = true)
    public Optional<DateView> find(UUID userId, UUID id) { return dates.findByIdAndUserId(id, userId).map(this::view); }

    /** One yearly reminder per offset: first due at the next occurrence of (date − offset) at 09:00 local that is still ahead. */
    private void schedule(UUID userId, ImportantDate d, ZoneId zone) {
        ZonedDateTime now = clock.instant().atZone(zone);
        for (int before : d.remindDaysBefore()) {
            LocalDate occurrence = d.nextOccurrence(now.toLocalDate());
            ZonedDateTime due = occurrence.minusDays(before).atTime(HOUR, 0).atZone(zone);
            while (!due.isAfter(now)) {   // e.g. "7 days before" when the date is tomorrow → next year's occurrence
                occurrence = d.in(occurrence.getYear() + 1);
                due = occurrence.minusDays(before).atTime(HOUR, 0).atZone(zone);
            }
            String label = before == 0 ? d.getLabel() : d.getLabel() + " in " + before + (before == 1 ? " day" : " days");
            reminders.createInternal(userId, new ListDtos.CreateReminder(null, label, due.toInstant(), zone.getId(), Reminder.Kind.REMINDER, Reminder.Recurrence.YEARLY, d.getId()));
        }
    }

    private static ZoneId validate(DateRequest req) {
        ZoneId zone;
        try { zone = ZoneId.of(req.timezone()); } catch (DateTimeException e) { throw ApiException.badRequest("Unknown timezone."); }
        if (req.day() > YearMonth.of(2024, req.month()).lengthOfMonth()) throw ApiException.badRequest("That day does not exist in that month.");
        if (req.year() != null && (req.year() < 1900 || req.year() > LocalDate.now().getYear() + 50)) throw ApiException.badRequest("That year looks wrong.");
        if (req.remindDaysBefore() != null && (req.remindDaysBefore().size() > MAX_OFFSETS || req.remindDaysBefore().stream().anyMatch(n -> n == null || n < 0 || n > 365)))
            throw ApiException.badRequest("Advance reminders must be 0–365 days (at most " + MAX_OFFSETS + ").");
        return zone;
    }

    private static String blankToNull(String s) { return s == null || s.isBlank() ? null : s.trim(); }

    DateView view(ImportantDate d) {
        LocalDate today = LocalDate.now(clock.withZone(zone(d)));
        return new DateView(d.getId(), d.getLabel(), d.getRelation(), d.getMonth(), d.getDay(), d.getYear(), d.remindDaysBefore(), d.nextOccurrence(today),
                d.getTimezone(), reminders.scheduledForImportantDate(d.getUserId(), d.getId()).stream().map(ReminderService::view).toList(), d.getCreatedAt(), d.getUpdatedAt());
    }

    private static ZoneId zone(ImportantDate d) { try { return ZoneId.of(d.getTimezone()); } catch (DateTimeException e) { return ZoneOffset.UTC; } }

    @Override public String domain() { return "important-dates"; }
    @Override public void eraseUserData(UUID userId) { dates.deleteByUserId(userId); }
    @Override public Object exportUserData(UUID userId) { return Map.of("importantDates", list(userId)); }
}
