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
                req.label().trim(), req.dueAt(), req.timezone(), clock.instant()));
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
        r.update(req.label() == null ? null : req.label().trim(), req.dueAt(), req.timezone(), clock.instant());
        sync(me.userId(), r.getId());
        return view(reminders.save(r));
    }

    @Transactional
    public void cancel(AuthenticatedUser me, UUID id) {
        Reminder r = reminders.findByIdAndOwnerId(id, me.userId()).orElseThrow(() -> ApiException.notFound("Reminder"));
        r.cancel(clock.instant());
        reminders.save(r);
        sync(me.userId(), r.getId());
    }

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
            r.fired(now);
            reminders.save(r);
            Map<String, String> data = Map.of("reminderId", r.getId().toString(), "clientReminderId", r.getClientReminderId() == null ? "" : r.getClientReminderId());
            events.publishEvent(new DomainEvents.PushRequested(r.getOwnerId(), null, "reminder.due", "rem:" + r.getId(), data, true, true));
            devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(r.getOwnerId())
                    .forEach(d -> events.publishEvent(new DomainEvents.RealtimeFrame(r.getOwnerId(), d.getId(), "reminder.due", data)));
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

    static ReminderView view(Reminder r) {
        return new ReminderView(r.getId(), r.getClientReminderId(), r.getLabel(), r.getDueAt(), r.getTimezone(), r.getState(), r.getCreatedAt(), r.getFiredAt());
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
