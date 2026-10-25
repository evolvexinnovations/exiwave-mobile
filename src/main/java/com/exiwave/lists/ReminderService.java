package com.exiwave.lists;

import com.exiwave.common.api.PageResponse;
import com.exiwave.common.config.ExiWaveProperties;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.events.DomainEvents;
import com.exiwave.common.lifecycle.AccountDataEraser;
import com.exiwave.common.lifecycle.AccountDataExporter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.identity.DeviceRepository;
import com.exiwave.lists.ListDtos.*;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.data.domain.PageRequest;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.*;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/** Reminders: validated due time + timezone; fired by a SKIP LOCKED sweep that raises a push and a realtime frame. */
@Service
public class ReminderService implements AccountDataEraser, AccountDataExporter {
    private static final Logger log = LoggerFactory.getLogger(ReminderService.class);
    private static final int MAX_SCHEDULED = 500;

    private final ListRepositories.Reminders reminders;
    private final DeviceRepository devices;
    private final ApplicationEventPublisher events;
    private final ExiWaveProperties props;
    private final Clock clock;

    public ReminderService(ListRepositories.Reminders reminders, DeviceRepository devices, ApplicationEventPublisher events, ExiWaveProperties props, Clock clock) {
        this.reminders = reminders;
        this.devices = devices;
        this.events = events;
        this.props = props;
        this.clock = clock;
    }

    @Transactional
    public ReminderView create(AuthenticatedUser me, CreateReminder req) {
        return view(createInternal(me.userId(), req));
    }

    @Transactional
    public Reminder createInternal(UUID userId, CreateReminder req) {
        validate(req.dueAt(), req.timezone());
        if (req.clientReminderId() != null && !req.clientReminderId().isBlank()) {
            var existing = reminders.findByOwnerIdAndClientReminderId(userId, req.clientReminderId());
            if (existing.isPresent()) return existing.get();
        }
        if (reminders.countByOwnerIdAndState(userId, "SCHEDULED") >= MAX_SCHEDULED) throw ApiException.badRequest("Reminder limit reached.");
        Reminder r = reminders.save(new Reminder(userId, req.clientReminderId() == null || req.clientReminderId().isBlank() ? null : req.clientReminderId(),
                req.label().trim(), req.dueAt(), req.timezone(), req.kind(), req.recurrence(), req.importantDateId(), clock.instant()));
        sync(userId, r.getId());
        return r;
    }

    void validate(Instant dueAt, String timezone) {
        if (timezone != null) {
            try { ZoneId.of(timezone); } catch (DateTimeException e) { throw ApiException.badRequest("Unknown timezone."); }
        }
        if (dueAt != null) {
            Instant now = clock.instant();
            if (dueAt.isBefore(now.minus(Duration.ofMinutes(1)))) throw ApiException.badRequest("The reminder time is in the past.");
            if (dueAt.isAfter(now.plus(Duration.ofDays(366)))) throw ApiException.badRequest("Reminders can be set up to a year ahead.");
        }
    }

    @Transactional(readOnly = true)
    public PageResponse<ReminderView> list(AuthenticatedUser me, String state, int page, int size) {
        return PageResponse.from(reminders.findByOwnerIdAndStateOrderByDueAtAsc(me.userId(), state == null ? "SCHEDULED" : state, PageRequest.of(page, Math.min(size, 200))), ReminderService::view);
    }

    @Transactional
    public ReminderView update(AuthenticatedUser me, UUID id, UpdateReminder req) {
        Reminder r = reminders.findByIdAndOwnerId(id, me.userId()).orElseThrow(() -> ApiException.notFound("Reminder"));
        validate(req.dueAt(), req.timezone());
        return view(updateInternal(me.userId(), id, req));
    }

    @Transactional
    public Reminder updateInternal(UUID userId, UUID id, UpdateReminder req) {
        Reminder r = reminders.findByIdAndOwnerId(id, userId).orElseThrow(() -> ApiException.notFound("Reminder"));
        validate(req.dueAt(), req.timezone());
        r.update(req.label() == null ? null : req.label().trim(), req.dueAt(), req.timezone(), req.kind(), req.recurrence(), clock.instant());
        sync(userId, r.getId());
        return reminders.save(r);
    }

    @Transactional
    public void cancel(AuthenticatedUser me, UUID id) { cancelInternal(me.userId(), id); }

    @Transactional
    public Reminder cancelInternal(UUID userId, UUID id) {
        Reminder r = reminders.findByIdAndOwnerId(id, userId).orElseThrow(() -> ApiException.notFound("Reminder"));
        r.cancel(clock.instant());
        reminders.save(r);
        sync(userId, r.getId());
        return r;
    }

    /** Cancels every reminder backing an important date (used when the date is edited or deleted). */
    @Transactional
    public int cancelForImportantDate(UUID userId, UUID importantDateId) {
        List<Reminder> linked = reminders.findByOwnerIdAndImportantDateIdAndState(userId, importantDateId, "SCHEDULED");
        Instant now = clock.instant();
        linked.forEach(r -> { r.cancel(now); reminders.save(r); sync(userId, r.getId()); });
        return linked.size();
    }

    @Transactional(readOnly = true)
    public List<Reminder> scheduledForImportantDate(UUID userId, UUID importantDateId) {
        return reminders.findByOwnerIdAndImportantDateIdAndState(userId, importantDateId, "SCHEDULED");
    }

    /** For Exi: the user's scheduled reminders due up to {@code until} (null = all), soonest first. */
    @Transactional(readOnly = true)
    public List<Reminder> scheduled(UUID userId, Instant until) {
        return reminders.findByOwnerIdAndStateOrderByDueAtAsc(userId, "SCHEDULED", PageRequest.of(0, 200)).getContent().stream()
                .filter(r -> until == null || !r.getDueAt().isAfter(until)).toList();
    }

    @Transactional(readOnly = true)
    public java.util.Optional<Reminder> find(UUID userId, UUID id) { return reminders.findByIdAndOwnerId(id, userId); }

    @Scheduled(fixedDelayString = "PT15S", initialDelayString = "PT20S")
    public void fireDue() {
        try {
            fireDueBatch(200);
        } catch (RuntimeException e) {
            log.error("reminder sweep failed", e);
        }
    }

    @Transactional
    public int fireDueBatch(int limit) {
        Instant now = clock.instant();
        List<Reminder> due = reminders.claimDue(now, limit);
        for (Reminder r : due) {
            String at = at(r);           // the occurrence that is firing (before any recurrence roll-forward)
            r.fired(now);
            reminders.save(r);
            String type = r.getKind() == Reminder.Kind.ALARM ? "reminder.alarm" : "reminder.due";
            Map<String, String> data = Map.of("reminderId", r.getId().toString(), "clientReminderId", r.getClientReminderId() == null ? "" : r.getClientReminderId(),
                    "title", r.getLabel(), "at", at, "kind", r.getKind().name());
            // Dedupe key includes the occurrence so a recurring reminder's next fire is not swallowed.
            events.publishEvent(new DomainEvents.PushRequested(r.getOwnerId(), null, type, "rem:" + r.getId() + ":" + at, data, true, true));
            devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(r.getOwnerId())
                    .forEach(d -> events.publishEvent(new DomainEvents.RealtimeFrame(r.getOwnerId(), d.getId(), type, data)));
        }
        return due.size();
    }

    @Transactional
    public int purgeFinished() {
        return reminders.deleteFinishedBefore(clock.instant().minus(Duration.ofDays(30)));
    }

    private void sync(UUID userId, UUID reminderId) {
        Map<String, String> data = Map.of("reminderId", reminderId.toString());
        devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(userId)
                .forEach(d -> events.publishEvent(new DomainEvents.RealtimeFrame(userId, d.getId(), "reminder.changed", data)));
    }

    public static ReminderView view(Reminder r) {
        return new ReminderView(r.getId(), r.getClientReminderId(), r.getLabel(), r.getDueAt(), at(r), r.getTimezone(), r.getKind(), r.getRecurrence(),
                r.getImportantDateId(), r.getState(), r.getCreatedAt(), r.getFiredAt());
    }

    /** Local wall-clock rendering of the due moment, e.g. {@code 2026-10-26T06:30:00+05:30}. */
    public static String at(Reminder r) {
        return r.getDueAt().atZone(r.zone()).truncatedTo(java.time.temporal.ChronoUnit.SECONDS).format(java.time.format.DateTimeFormatter.ISO_OFFSET_DATE_TIME);
    }

    @Override
    public String domain() { return "reminders"; }

    @Override
    public void eraseUserData(UUID userId) { reminders.deleteByOwner(userId); }

    @Override
    public Object exportUserData(UUID userId) {
        return Map.of("reminders", reminders.findByOwnerId(userId).stream().map(ReminderService::view).toList());
    }
}
