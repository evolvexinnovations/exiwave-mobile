package com.exiwave.lists;

import jakarta.validation.constraints.*;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public final class ListDtos {
    private ListDtos() {}

    public record CreateList(@NotBlank @Size(max = 100) String name) {}
    public record RenameList(@NotBlank @Size(max = 100) String name) {}
    public record ListView(UUID id, UUID ownerId, String name, boolean canEdit, int itemCount, int openCount, long version, Instant createdAt, Instant updatedAt) {}
    public record ListDetail(ListView list, List<ItemView> items, List<ShareView> shares) {}
    public record AddItem(@Size(max = 64) @Pattern(regexp = "[A-Za-z0-9._:-]*") String clientItemId, @NotBlank @Size(max = 200) String text, @Size(max = 32) String quantity) {}
    public record UpdateItem(@Size(max = 200) String text, @Size(max = 32) String quantity, Boolean completed) {}
    public record ItemView(UUID id, String clientItemId, String text, String quantity, boolean completed, Instant completedAt, UUID createdBy, Instant createdAt, Instant updatedAt) {}
    public record ShareRequest(@NotNull UUID userId, @NotNull @Pattern(regexp = "VIEW|EDIT") String permission) {}
    public record ShareView(UUID userId, String permission) {}

    public record CreateReminder(@Size(max = 64) @Pattern(regexp = "[A-Za-z0-9._:-]*") String clientReminderId, @NotBlank @Size(max = 200) String label,
                                 @NotNull Instant dueAt, @NotBlank @Size(max = 64) String timezone,
                                 Reminder.Kind kind, Reminder.Recurrence recurrence, UUID importantDateId) {
        public CreateReminder(String clientReminderId, String label, Instant dueAt, String timezone) { this(clientReminderId, label, dueAt, timezone, null, null, null); }
    }
    public record UpdateReminder(@Size(max = 200) String label, Instant dueAt, @Size(max = 64) String timezone, Reminder.Kind kind, Reminder.Recurrence recurrence) {
        public UpdateReminder(String label, Instant dueAt, String timezone) { this(label, dueAt, timezone, null, null); }
    }
    /** {@code at} = {@code dueAt} rendered in {@code timezone} (local ISO with offset) so the app can schedule exact device alarms. */
    public record ReminderView(UUID id, String clientReminderId, String label, Instant dueAt, String at, String timezone, Reminder.Kind kind,
                               Reminder.Recurrence recurrence, UUID importantDateId, String state, Instant createdAt, Instant firedAt) {}
}
