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
        List<TemporaryOverride> overrides,
        /** 12 Dec: Timer Rules (one per channel at most). May be null in snapshots cached before the field existed. */
        List<TimerRule> timerRules
) {
    /** The snapshot as it was before Timer Rule periods (no rules). */
    public PolicySnapshot(UUID userId, long version, BasePolicy callBase, BasePolicy messageBase, String unknownContactMode,
                          boolean callScheduleEnabled, boolean messageScheduleEnabled, boolean quietHoursEnabled,
                          LocalTime quietStart, LocalTime quietEnd, boolean dndEnabled, Instant dndUntil, String timezone,
                          boolean readReceiptsEnabled, List<PersonRule> personRules, List<ScheduleWindow> windows,
                          List<TemporaryOverride> overrides) {
        this(userId, version, callBase, messageBase, unknownContactMode, callScheduleEnabled, messageScheduleEnabled,
                quietHoursEnabled, quietStart, quietEnd, dndEnabled, dndUntil, timezone, readReceiptsEnabled, personRules,
                windows, overrides, List.of());
    }

    /**
     * A Timer Rule: one-to-one calls or messages to this user are held off from {@code start} (inclusive) to
     * {@code end} (exclusive). Absolute instants - the same moment on every device and in every timezone.
     */
    public record TimerRule(Channel channel, Instant start, Instant end) {
        public boolean activeAt(Instant now) { return start != null && end != null && !now.isBefore(start) && now.isBefore(end); }
        public String status(Instant now) { return now.isBefore(start) ? "SCHEDULED" : now.isBefore(end) ? "ACTIVE" : "EXPIRED"; }
    }

    /** The Timer Rule for a channel that is in force right now, if any (VIDEO_CALL counts as CALL). */
    public boolean timerActive(Channel channel, Instant now) {
        if (timerRules == null) return false;
        Channel c = channel == Channel.VIDEO_CALL ? Channel.CALL : channel;
        for (TimerRule r : timerRules) if (r.channel() == c && r.activeAt(now)) return true;
        return false;
    }

    /**
     * A per-person rule. When {@code allow} is true and both window bounds are set, this person may
     * reach the user ONLY within [windowStart, windowEnd) in the user's timezone (end &lt;= start
     * wraps past midnight); outside it the attempt is denied even if the base policy would allow it.
     */
    public record PersonRule(UUID subjectUserId, Channel channel, boolean allow, boolean bypassSchedule,
                             boolean bypassQuietHours, LocalTime windowStart, LocalTime windowEnd) {
        /** A rule without a per-person time window. */
        public PersonRule(UUID subjectUserId, Channel channel, boolean allow, boolean bypassSchedule, boolean bypassQuietHours) {
            this(subjectUserId, channel, allow, bypassSchedule, bypassQuietHours, null, null);
        }
        public boolean hasWindow() { return windowStart != null && windowEnd != null; }
    }
    /** ISO day of week 1..7, local times in {@link #timezone}; end <= start crosses midnight. */
    public record ScheduleWindow(Channel channel, int dayOfWeek, LocalTime start, LocalTime end) {}
    /** OPEN ignores the schedule until {@code until}; CLOSED admits only bypass rules. */
    public record TemporaryOverride(UUID id, Channel channel, String mode, Instant until) {}

    public static PolicySnapshot defaults(UUID userId) {
        // Version 1 matches the row lazily created on first write (CommunicationPolicy starts at 1),
        // so a client that reads defaults then saves with that version does not hit a phantom conflict.
        return new PolicySnapshot(userId, 1, BasePolicy.CONTACTS_ONLY, BasePolicy.EVERYONE, "ALLOW", false, false,
                false, null, null, false, null, "UTC", true, List.of(), List.of(), List.of());
    }
}
