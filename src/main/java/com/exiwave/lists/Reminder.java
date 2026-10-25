package com.exiwave.lists;

import jakarta.persistence.*;

import java.time.*;
import java.util.UUID;

/**
 * Server-side reminder metadata: only what is needed to deliver a push at the right moment
 * (a short label, due instant, timezone, kind, recurrence). Notes and details stay on the device.
 */
@Entity
@Table(name = "reminder")
public class Reminder {
    /** REMINDER = notification; ALARM = the app also schedules an exact local alarm and the push uses {@code reminder.alarm}. */
    public enum Kind { REMINDER, ALARM }
    public enum Recurrence {
        NONE, DAILY, WEEKLY, MONTHLY, YEARLY, WEEKDAYS;

        /** Next due moment strictly after {@code after}, stepping in local time so DST/offsets never shift the wall-clock time. */
        public Instant next(Instant dueAt, ZoneId zone, Instant after) {
            if (this == NONE) return null;
            ZonedDateTime t = dueAt.atZone(zone);
            for (int guard = 0; guard < 5000 && !t.toInstant().isAfter(after); guard++) {
                t = switch (this) {
                    case DAILY -> t.plusDays(1);
                    case WEEKLY -> t.plusWeeks(1);
                    case MONTHLY -> t.plusMonths(1);
                    case YEARLY -> t.plusYears(1);
                    case WEEKDAYS -> {
                        ZonedDateTime n = t.plusDays(1);
                        while (n.getDayOfWeek() == DayOfWeek.SATURDAY || n.getDayOfWeek() == DayOfWeek.SUNDAY) n = n.plusDays(1);
                        yield n;
                    }
                    case NONE -> t;
                };
            }
            return t.toInstant();
        }
    }

    @Id private UUID id;
    @Column(name = "owner_id", nullable = false) private UUID ownerId;
    @Column(name = "client_reminder_id", length = 64) private String clientReminderId;
    @Column(nullable = false, length = 200) private String label;
    @Column(name = "due_at", nullable = false) private Instant dueAt;
    @Column(nullable = false, length = 64) private String timezone;
    @Column(nullable = false, length = 12) private String state = "SCHEDULED";
    @Enumerated(EnumType.STRING) @Column(nullable = false, length = 12) private Kind kind = Kind.REMINDER;
    @Enumerated(EnumType.STRING) @Column(nullable = false, length = 12) private Recurrence recurrence = Recurrence.NONE;
    @Column(name = "important_date_id") private UUID importantDateId;
    @Column(name = "created_at", nullable = false) private Instant createdAt;
    @Column(name = "updated_at", nullable = false) private Instant updatedAt;
    @Column(name = "fired_at") private Instant firedAt;

    protected Reminder() {}
    public Reminder(UUID ownerId, String clientReminderId, String label, Instant dueAt, String timezone, Instant now) {
        this(ownerId, clientReminderId, label, dueAt, timezone, Kind.REMINDER, Recurrence.NONE, null, now);
    }
    public Reminder(UUID ownerId, String clientReminderId, String label, Instant dueAt, String timezone, Kind kind, Recurrence recurrence, UUID importantDateId, Instant now) {
        this.id = UUID.randomUUID(); this.ownerId = ownerId; this.clientReminderId = clientReminderId; this.label = label; this.dueAt = dueAt;
        this.timezone = timezone; this.kind = kind == null ? Kind.REMINDER : kind; this.recurrence = recurrence == null ? Recurrence.NONE : recurrence;
        this.importantDateId = importantDateId; this.createdAt = now; this.updatedAt = now;
    }

    public UUID getId() { return id; }
    public UUID getOwnerId() { return ownerId; }
    public String getClientReminderId() { return clientReminderId; }
    public String getLabel() { return label; }
    public Instant getDueAt() { return dueAt; }
    public String getTimezone() { return timezone; }
    public String getState() { return state; }
    public Kind getKind() { return kind; }
    public Recurrence getRecurrence() { return recurrence; }
    public UUID getImportantDateId() { return importantDateId; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }
    public Instant getFiredAt() { return firedAt; }
    public ZoneId zone() { try { return ZoneId.of(timezone); } catch (DateTimeException e) { return ZoneOffset.UTC; } }
    public void update(String label, Instant dueAt, String timezone, Instant now) { update(label, dueAt, timezone, null, null, now); }
    public void update(String label, Instant dueAt, String timezone, Kind kind, Recurrence recurrence, Instant now) {
        if (label != null) this.label = label;
        if (dueAt != null) this.dueAt = dueAt;
        if (timezone != null) this.timezone = timezone;
        if (kind != null) this.kind = kind;
        if (recurrence != null) this.recurrence = recurrence;
        this.state = "SCHEDULED"; this.firedAt = null; this.updatedAt = now;
    }
    public void cancel(Instant now) { this.state = "CANCELLED"; this.updatedAt = now; }
    /** One-off reminders end here; recurring ones roll forward and stay SCHEDULED ({@code firedAt} = last fire). */
    public void fired(Instant now) {
        this.firedAt = now; this.updatedAt = now;
        Instant next = recurrence.next(dueAt, zone(), now);
        if (next == null) this.state = "FIRED"; else this.dueAt = next;
    }
}
