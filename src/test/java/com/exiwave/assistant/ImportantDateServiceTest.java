package com.exiwave.assistant;

import com.exiwave.common.error.ApiException;
import com.exiwave.lists.ListDtos;
import com.exiwave.lists.Reminder;
import com.exiwave.lists.ReminderService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;

import java.time.*;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class ImportantDateServiceTest {
    @Mock ImportantDateRepository repo;
    @Mock ReminderService reminders;

    private final ZoneId ist = ZoneId.of("Asia/Kolkata");
    private final Instant now = ZonedDateTime.of(2026, 10, 25, 10, 0, 0, 0, ist).toInstant();
    private final UUID uid = UUID.randomUUID();
    private ImportantDateService service;

    @BeforeEach
    void setUp() {
        service = new ImportantDateService(repo, reminders, Clock.fixed(now, ZoneOffset.UTC));
        when(repo.save(any())).thenAnswer(inv -> inv.getArgument(0));
        when(reminders.createInternal(eq(uid), any())).thenAnswer(inv -> {
            ListDtos.CreateReminder r = inv.getArgument(1);
            return new Reminder(uid, null, r.label(), r.dueAt(), r.timezone(), r.kind(), r.recurrence(), r.importantDateId(), now);
        });
        when(reminders.scheduledForImportantDate(eq(uid), any())).thenReturn(List.of());
    }

    @Test
    void birthdaySchedulesYearlyRemindersAtNineLocalOnEachOffset() {
        var v = service.create(uid, new ImportantDateService.DateRequest("Sister's birthday", "sister", 8, 14, null, List.of(1, 0), "Asia/Kolkata"));
        assertThat(v.nextOccurrence()).isEqualTo(LocalDate.of(2027, 8, 14));   // Aug 14 2026 already passed
        assertThat(v.remindDaysBefore()).containsExactly(0, 1);
        assertThat(v.year()).isNull();

        ArgumentCaptor<ListDtos.CreateReminder> cap = ArgumentCaptor.forClass(ListDtos.CreateReminder.class);
        verify(reminders, times(2)).createInternal(eq(uid), cap.capture());
        var onDay = cap.getAllValues().get(0);
        var dayBefore = cap.getAllValues().get(1);
        assertThat(onDay.recurrence()).isEqualTo(Reminder.Recurrence.YEARLY);
        assertThat(onDay.kind()).isEqualTo(Reminder.Kind.REMINDER);
        assertThat(onDay.importantDateId()).isEqualTo(v.id());
        assertThat(onDay.dueAt()).isEqualTo(ZonedDateTime.of(2027, 8, 14, 9, 0, 0, 0, ist).toInstant());
        assertThat(onDay.label()).isEqualTo("Sister's birthday");
        assertThat(dayBefore.dueAt()).isEqualTo(ZonedDateTime.of(2027, 8, 13, 9, 0, 0, 0, ist).toInstant());
        assertThat(dayBefore.label()).isEqualTo("Sister's birthday in 1 day");
    }

    @Test
    void offsetAlreadyPassedThisYearGoesToNextYearAndFeb29FallsBack() {
        // date is tomorrow (Oct 26); "7 days before" is in the past → next year's occurrence; "0" is still tomorrow
        service.create(uid, new ImportantDateService.DateRequest("Anniversary", null, 10, 26, 2010, List.of(7, 0), "Asia/Kolkata"));
        ArgumentCaptor<ListDtos.CreateReminder> cap = ArgumentCaptor.forClass(ListDtos.CreateReminder.class);
        verify(reminders, times(2)).createInternal(eq(uid), cap.capture());
        assertThat(cap.getAllValues().get(0).dueAt()).isEqualTo(ZonedDateTime.of(2026, 10, 26, 9, 0, 0, 0, ist).toInstant());
        assertThat(cap.getAllValues().get(1).dueAt()).isEqualTo(ZonedDateTime.of(2027, 10, 19, 9, 0, 0, 0, ist).toInstant());

        ImportantDate leap = new ImportantDate(uid, "Leap", null, 2, 29, null, List.of(0), "Asia/Kolkata", now);
        assertThat(leap.nextOccurrence(LocalDate.of(2026, 10, 25))).isEqualTo(LocalDate.of(2027, 2, 28));
        assertThat(leap.nextOccurrence(LocalDate.of(2028, 1, 1))).isEqualTo(LocalDate.of(2028, 2, 29));
    }

    @Test
    void updateRebuildsRemindersAndDeleteCancelsThem() {
        ImportantDate d = new ImportantDate(uid, "Dad's birthday", "father", 3, 5, null, List.of(0), "Asia/Kolkata", now);
        when(repo.findByIdAndUserId(d.getId(), uid)).thenReturn(Optional.of(d));

        var v = service.update(uid, d.getId(), new ImportantDateService.DateRequest("Dad's birthday", "father", 3, 6, 1960, List.of(3), "Asia/Kolkata"));
        assertThat(v.day()).isEqualTo(6);
        assertThat(v.year()).isEqualTo(1960);
        verify(reminders).cancelForImportantDate(uid, d.getId());
        ArgumentCaptor<ListDtos.CreateReminder> cap = ArgumentCaptor.forClass(ListDtos.CreateReminder.class);
        verify(reminders).createInternal(eq(uid), cap.capture());
        assertThat(cap.getValue().dueAt()).isEqualTo(ZonedDateTime.of(2027, 3, 3, 9, 0, 0, 0, ist).toInstant());

        service.delete(uid, d.getId());
        verify(reminders, times(2)).cancelForImportantDate(uid, d.getId());
        verify(repo).delete(d);
    }

    @Test
    void validation() {
        assertThatThrownBy(() -> service.create(uid, new ImportantDateService.DateRequest("x", null, 2, 30, null, null, "Asia/Kolkata"))).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> service.create(uid, new ImportantDateService.DateRequest("x", null, 2, 3, null, List.of(400), "Asia/Kolkata"))).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> service.create(uid, new ImportantDateService.DateRequest("x", null, 2, 3, null, null, "Mars/Olympus"))).isInstanceOf(ApiException.class);
        verify(reminders, never()).createInternal(any(), any());
    }
}
