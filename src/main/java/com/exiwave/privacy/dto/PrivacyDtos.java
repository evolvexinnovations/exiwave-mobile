package com.exiwave.privacy.dto;

import com.exiwave.privacy.BasePolicy;
import com.exiwave.privacy.Channel;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;

import java.time.Instant;
import java.time.LocalTime;
import java.util.List;
import java.util.UUID;

public final class PrivacyDtos {
    private PrivacyDtos() {}

    public record PolicyView(long version, BasePolicy callBase, BasePolicy messageBase, String unknownContactMode,
                             boolean callScheduleEnabled, boolean messageScheduleEnabled, boolean quietHoursEnabled,
                             LocalTime quietStart, LocalTime quietEnd, boolean dndEnabled, Instant dndUntil, String timezone,
                             boolean readReceiptsEnabled, List<PersonRuleView> people, List<WindowView> schedule,
                             List<OverrideView> overrides, Instant updatedAt,
                             /** 12 Dec: Timer Rules with their status by the SERVER's clock, and that clock. */
                             List<TimerRuleView> timerRules, Instant serverTime) {}

    /** status: SCHEDULED (not started), ACTIVE (in force now) or EXPIRED (over - no longer restricts anything). */
    public record TimerRuleView(Channel channel, Instant startsAt, Instant endsAt, String status) {}
    public record SetTimerRule(@NotNull Instant startsAt, @NotNull Instant endsAt) {}

    public record PersonRuleView(UUID userId, Channel channel, boolean allow, boolean bypassSchedule,
                                 boolean bypassQuietHours, LocalTime windowStart, LocalTime windowEnd) {}
    public record WindowView(Channel channel, @Min(1) @Max(7) int dayOfWeek, @NotNull LocalTime start, @NotNull LocalTime end) {}
    public record OverrideView(UUID id, Channel channel, String mode, Instant until) {}

    /** Partial update; null fields are left unchanged. {@code expectedVersion} enables optimistic concurrency. */
    public record UpdatePolicy(Long expectedVersion, BasePolicy callBase, BasePolicy messageBase,
                               @Pattern(regexp = "ALLOW|REJECT") String unknownContactMode,
                               Boolean callScheduleEnabled, Boolean messageScheduleEnabled, Boolean quietHoursEnabled,
                               LocalTime quietStart, LocalTime quietEnd, Boolean dndEnabled, Instant dndUntil,
                               @Size(max = 64) String timezone, Boolean readReceiptsEnabled) {}

    public record ReplaceSchedule(@NotNull @Size(max = 56) List<@Valid WindowView> windows) {}

    /** windowStart/windowEnd (optional): when allow=true and both are set, this person may reach the
     *  user only within that time-of-day window (user's timezone; end &lt;= start wraps past midnight). */
    public record SetPersonRule(@NotNull Channel channel, boolean allow, boolean bypassSchedule,
                                boolean bypassQuietHours, LocalTime windowStart, LocalTime windowEnd) {}

    public record CreateOverride(@NotNull Channel channel, @NotNull @Pattern(regexp = "OPEN|CLOSED") String mode,
                                 @NotNull @Future Instant until) {}

    /** What a sender may learn about reaching someone: only whether it is allowed right now. */
    public record CheckResult(UUID userId, Channel channel, boolean allowed) {}
}
