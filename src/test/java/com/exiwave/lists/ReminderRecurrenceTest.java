package com.exiwave.lists;

import com.exiwave.common.config.ExiWaveProperties;
import com.exiwave.common.events.DomainEvents;
import com.exiwave.identity.DeviceRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;
import org.springframework.context.ApplicationEventPublisher;

import java.time.*;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class ReminderRecurrenceTest {
    @Mock ListRepositories.Reminders repo;
    @Mock DeviceRepository devices;
    @Mock ApplicationEventPublisher events;
    @Mock ExiWaveProperties props;

    private final ZoneId ist = ZoneId.of("Asia/Kolkata");
    private final UUID uid = UUID.randomUUID();

    @Test
    void recurrenceStepsInLocalTimeAndSkipsWeekends() {
        Instant fri = ZonedDateTime.of(2026, 10, 30, 9, 0, 0, 0, ist).toInstant();
        assertThat(Reminder.Recurrence.WEEKDAYS.next(fri, ist, fri).atZone(ist).toLocalDate()).isEqualTo(LocalDate.of(2026, 11, 2));   // Monday
        assertThat(Reminder.Recurrence.DAILY.next(fri, ist, fri.plus(Duration.ofDays(3))).atZone(ist)).isEqualTo(ZonedDateTime.of(2026, 11, 3, 9, 0, 0, 0, ist));
        assertThat(Reminder.Recurrence.NONE.next(fri, ist, fri)).isNull();
        Instant feb29 = ZonedDateTime.of(2028, 2, 29, 9, 0, 0, 0, ist).toInstant();
        assertThat(Reminder.Recurrence.YEARLY.next(feb29, ist, feb29).atZone(ist).toLocalDate()).isEqualTo(LocalDate.of(2029, 2, 28));
        // DST zone: wall-clock time is preserved across the autumn change
        ZoneId ny = ZoneId.of("America/New_York");
        Instant beforeDst = ZonedDateTime.of(2026, 10, 31, 7, 0, 0, 0, ny).toInstant();
        assertThat(Reminder.Recurrence.WEEKLY.next(beforeDst, ny, beforeDst).atZone(ny).toLocalTime()).isEqualTo(LocalTime.of(7, 0));
    }

    @Test
    void alarmFiresAsReminderAlarmAndRecurringOnesRollForward() {
        Instant now = Instant.parse("2026-10-26T01:00:30Z");   // 06:30:30 IST
        Clock clock = Clock.fixed(now, ZoneOffset.UTC);
        Instant due = ZonedDateTime.of(2026, 10, 26, 6, 30, 0, 0, ist).toInstant();
        Reminder alarm = new Reminder(uid, null, "Wake up", due, ist.getId(), Reminder.Kind.ALARM, Reminder.Recurrence.DAILY, null, now.minusSeconds(3600));
        Reminder once = new Reminder(uid, "c1", "Water plants", due, ist.getId(), Reminder.Kind.REMINDER, Reminder.Recurrence.NONE, null, now.minusSeconds(3600));
        when(repo.claimDue(now, 200)).thenReturn(List.of(alarm, once));
        when(devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(uid)).thenReturn(List.of());
        ReminderService service = new ReminderService(repo, devices, events, props, clock);

        assertThat(service.fireDueBatch(200)).isEqualTo(2);

        ArgumentCaptor<Object> cap = ArgumentCaptor.forClass(Object.class);
        verify(events, atLeast(2)).publishEvent(cap.capture());
        List<DomainEvents.PushRequested> pushes = cap.getAllValues().stream().filter(DomainEvents.PushRequested.class::isInstance).map(DomainEvents.PushRequested.class::cast).toList();
        assertThat(pushes).hasSize(2);
        assertThat(pushes.get(0).type()).isEqualTo("reminder.alarm");
        assertThat(pushes.get(0).data()).containsEntry("reminderId", alarm.getId().toString()).containsEntry("title", "Wake up").containsEntry("at", "2026-10-26T06:30:00+05:30").containsEntry("kind", "ALARM");
        assertThat(pushes.get(0).highPriority()).isTrue();
        assertThat(pushes.get(1).type()).isEqualTo("reminder.due");
        assertThat(pushes.get(1).data()).containsEntry("clientReminderId", "c1").containsEntry("kind", "REMINDER");

        // daily alarm rolled to tomorrow 06:30 IST and stays SCHEDULED; one-off is FIRED
        assertThat(alarm.getState()).isEqualTo("SCHEDULED");
        assertThat(alarm.getFiredAt()).isEqualTo(now);
        assertThat(alarm.getDueAt()).isEqualTo(ZonedDateTime.of(2026, 10, 27, 6, 30, 0, 0, ist).toInstant());
        assertThat(once.getState()).isEqualTo("FIRED");
        assertThat(ReminderService.view(alarm).at()).isEqualTo("2026-10-27T06:30:00+05:30");
    }

    @Test
    void createKeepsTimezoneKindAndRecurrence() {
        Instant now = Instant.parse("2026-10-25T04:30:00Z");
        ReminderService service = new ReminderService(repo, devices, events, props, Clock.fixed(now, ZoneOffset.UTC));
        when(repo.save(any())).thenAnswer(inv -> inv.getArgument(0));
        when(repo.countByOwnerIdAndState(uid, "SCHEDULED")).thenReturn(0L);
        Instant due = ZonedDateTime.of(2026, 10, 26, 9, 0, 0, 0, ist).toInstant();
        Reminder r = service.createInternal(uid, new ListDtos.CreateReminder(null, "Review", due, "Asia/Kolkata", Reminder.Kind.ALARM, Reminder.Recurrence.WEEKLY, null));
        var v = ReminderService.view(r);
        assertThat(v.kind()).isEqualTo(Reminder.Kind.ALARM);
        assertThat(v.recurrence()).isEqualTo(Reminder.Recurrence.WEEKLY);
        assertThat(v.at()).isEqualTo("2026-10-26T09:00:00+05:30");
        // defaults when the app sends the old 4-field body
        Reminder d = service.createInternal(uid, new ListDtos.CreateReminder(null, "Old client", due, "Asia/Kolkata"));
        assertThat(d.getKind()).isEqualTo(Reminder.Kind.REMINDER);
        assertThat(d.getRecurrence()).isEqualTo(Reminder.Recurrence.NONE);
    }
}
