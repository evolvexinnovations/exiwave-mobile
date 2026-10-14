package com.exiwave.privacy;

import java.time.Instant;
import java.time.LocalTime;
import java.util.List;
import java.util.UUID;

/**
 * Immutable, cacheable view of one user's communication policy. The evaluator works only on this
 * plus relationship facts, so REST, WebSocket, internal services and background consumers all get
 * the same answer for the same inputs.
 */
public record PolicySnapshot(
        UUID userId,
        long version,
        BasePolicy callBase,
        BasePolicy messageBase,
        String unknownContactMode,        // ALLOW | REJECT (MESSAGE + EVERYONE only)
        boolean callScheduleEnabled,
        boolean messageScheduleEnabled,
        boolean quietHoursEnabled,
        LocalTime quietStart,
        LocalTime quietEnd,
        boolean dndEnabled,
        Instant dndUntil,
        String timezone,
        boolean readReceiptsEnabled,
        List<PersonRule> personRules,
        List<ScheduleWindow> windows,
        List<TemporaryOverride> overrides
) {
    public record PersonRule(UUID subjectUserId, Channel channel, boolean allow, boolean bypassSchedule, boolean bypassQuietHours) {}
    /** ISO day of week 1..7, local times in {@link #timezone}; end <= start crosses midnight. */
    public record ScheduleWindow(Channel channel, int dayOfWeek, LocalTime start, LocalTime end) {}
    /** OPEN ignores the schedule until {@code until}; CLOSED admits only bypass rules. */
    public record TemporaryOverride(UUID id, Channel channel, String mode, Instant until) {}

    public static PolicySnapshot defaults(UUID userId) {
        return new PolicySnapshot(userId, 0, BasePolicy.CONTACTS_ONLY, BasePolicy.EVERYONE, "ALLOW", false, false,
                false, null, null, false, null, "UTC", true, List.of(), List.of(), List.of());
    }
}
