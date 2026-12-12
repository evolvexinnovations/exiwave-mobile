package com.exiwave.privacy;

import java.time.*;
import java.util.Optional;
import java.util.UUID;

/**
 * Deterministic communication-policy evaluation. Pure function of (snapshot, relationship facts,
 * channel, now). Precedence, highest first:
 * <ol>
 *   <li>Self-contact is a no-op (SELF).</li>
 *   <li>A block in either direction denies. Nothing below can override a block.</li>
 *   <li>A per-person DENY rule for the channel denies.</li>
 *   <li>An active CLOSED override denies unless the person rule has bypassSchedule.</li>
 *   <li>Base policy: NOBODY denies everyone; SELECTED requires an ALLOW rule; CONTACTS_ONLY requires
 *       contact or ALLOW rule; EVERYONE allows (MESSAGE: unknownContactMode=REJECT denies non-contacts).</li>
 *   <li>Schedule (if enabled for the channel and no active OPEN override): outside every window
 *       denies, unless the person rule has bypassSchedule.</li>
 *   <li>Timer Rule (12 Dec): inside the recipient's [start, end) period for the channel, ONE-TO-ONE traffic is
 *       denied (TIMER_RULE) unless an OPEN override is active or the person rule has bypassSchedule. Evaluations
 *       made for group features pass {@code oneToOne = false} and never see it. Expiry is just {@code now >= end}.</li>
 *   <li>Do Not Disturb: CALL is denied (DO_NOT_DISTURB) unless bypassQuietHours; MESSAGE is accepted
 *       with notify=false.</li>
 *   <li>Quiet hours: accepted, notify=false (both channels) unless bypassQuietHours.</li>
 * </ol>
 * Schedule and quiet-hour boundaries use the recipient's IANA timezone via java.time, so DST gaps
 * and overlaps follow the zone rules (a 02:30 start on a spring-forward day resolves to 03:30).
 */
public final class PolicyEvaluator {
    private PolicyEvaluator() {}

    public record Relationship(boolean recipientHasSenderAsContact, boolean recipientBlockedSender, boolean senderBlockedRecipient) {}

    public static Decision evaluate(PolicySnapshot p, UUID senderId, Relationship rel, Channel channel, Instant now) {
        return evaluate(p, senderId, rel, channel, now, true);
    }

    /** @param oneToOne false when the question comes from a group feature: Timer Rules then don't apply. */
    public static Decision evaluate(PolicySnapshot p, UUID senderId, Relationship rel, Channel channel, Instant now, boolean oneToOne) {
        long v = p.version();
        if (channel == Channel.VIDEO_CALL) {
            // A video call is first of all a call; only VIDEO_CALL-specific person rules/overrides add to that.
            Decision asCall = evaluate(p, senderId, rel, Channel.CALL, now, oneToOne);
            if (!asCall.authorized()) return asCall;
            Optional<PolicySnapshot.PersonRule> vr = p.personRules().stream()
                    .filter(r -> r.subjectUserId().equals(senderId) && r.channel() == Channel.VIDEO_CALL).findFirst();
            if (vr.isPresent() && !vr.get().allow()) return Decision.deny(Decision.Reason.PERSON_DENIED, v);
            if (vr.isPresent() && vr.get().hasWindow()
                    && !inWindow(now.atZone(zone(p.timezone())).toLocalTime(), vr.get().windowStart(), vr.get().windowEnd())) {
                return Decision.deny(Decision.Reason.PERSON_OUTSIDE_WINDOW, v);
            }
            boolean closed = p.overrides().stream().anyMatch(o -> o.channel() == Channel.VIDEO_CALL && "CLOSED".equals(o.mode()) && o.until().isAfter(now));
            if (closed) return Decision.deny(Decision.Reason.OVERRIDE_CLOSED, v);
            return asCall;
        }
        if (senderId.equals(p.userId())) return Decision.deny(Decision.Reason.SELF, v);
        if (rel.recipientBlockedSender()) return Decision.deny(Decision.Reason.BLOCKED_BY_RECIPIENT, v);
        if (rel.senderBlockedRecipient()) return Decision.deny(Decision.Reason.SENDER_BLOCKED_RECIPIENT, v);

        Optional<PolicySnapshot.PersonRule> rule = p.personRules().stream()
                .filter(r -> r.subjectUserId().equals(senderId) && r.channel() == channel).findFirst();
        if (rule.isPresent() && !rule.get().allow()) return Decision.deny(Decision.Reason.PERSON_DENIED, v);
        boolean explicitAllow = rule.isPresent() && rule.get().allow();
        boolean bypassSchedule = explicitAllow && rule.get().bypassSchedule();
        boolean bypassQuiet = explicitAllow && rule.get().bypassQuietHours();

        ZoneId zone = zone(p.timezone());
        ZonedDateTime local = now.atZone(zone);

        // Per-person time window: an ALLOW rule with a window permits this person ONLY within it,
        // in the user's timezone. Outside it the attempt is denied regardless of the base policy —
        // this is how "only let X reach me between 6-9pm" restricts a contact or everyone-reachable user.
        if (explicitAllow && rule.get().hasWindow()
                && !inWindow(local.toLocalTime(), rule.get().windowStart(), rule.get().windowEnd())) {
            return Decision.deny(Decision.Reason.PERSON_OUTSIDE_WINDOW, v);
        }

        Optional<PolicySnapshot.TemporaryOverride> override = p.overrides().stream()
                .filter(o -> o.channel() == channel && o.until().isAfter(now)).findFirst();
        if (override.isPresent() && "CLOSED".equals(override.get().mode()) && !bypassSchedule) {
            return Decision.deny(Decision.Reason.OVERRIDE_CLOSED, v);
        }

        BasePolicy base = channel == Channel.CALL ? p.callBase() : p.messageBase();
        switch (base) {
            case NOBODY -> { return Decision.deny(Decision.Reason.BASE_NOBODY, v); }
            case SELECTED_PEOPLE_ONLY -> { if (!explicitAllow) return Decision.deny(Decision.Reason.NOT_SELECTED, v); }
            case CONTACTS_ONLY -> { if (!explicitAllow && !rel.recipientHasSenderAsContact()) return Decision.deny(Decision.Reason.NOT_A_CONTACT, v); }
            case EVERYONE -> {
                if (channel == Channel.MESSAGE && "REJECT".equals(p.unknownContactMode()) && !explicitAllow
                        && !rel.recipientHasSenderAsContact()) return Decision.deny(Decision.Reason.UNKNOWN_REJECTED, v);
            }
        }

        boolean scheduleEnabled = channel == Channel.CALL ? p.callScheduleEnabled() : p.messageScheduleEnabled();
        boolean openOverride = override.isPresent() && "OPEN".equals(override.get().mode());
        if (scheduleEnabled && !openOverride && !bypassSchedule && !insideAnyWindow(p, channel, local)) {
            return Decision.deny(Decision.Reason.OUTSIDE_SCHEDULE, v);
        }
        if (oneToOne && !openOverride && !bypassSchedule && p.timerActive(channel, now)) {
            return Decision.deny(Decision.Reason.TIMER_RULE, v);
        }

        boolean dnd = p.dndEnabled() && (p.dndUntil() == null || p.dndUntil().isAfter(now));
        if (dnd && !bypassQuiet) {
            if (channel == Channel.CALL) return Decision.deny(Decision.Reason.DO_NOT_DISTURB, v);
            return Decision.allow(false, Decision.Reason.DO_NOT_DISTURB, v);
        }
        if (p.quietHoursEnabled() && p.quietStart() != null && p.quietEnd() != null && !bypassQuiet
                && inWindow(local.toLocalTime(), p.quietStart(), p.quietEnd())) {
            return Decision.allow(false, Decision.Reason.QUIET_HOURS, v);
        }
        return Decision.allow(true, Decision.Reason.ALLOWED, v);
    }

    /**
     * Notification-only evaluation for traffic that is authorized by other means (group membership):
     * applies DND and quiet hours with the sender's bypass rules, ignoring base policy and schedules.
     */
    public static boolean notifyNow(PolicySnapshot p, UUID senderId, Instant now) {
        boolean bypassQuiet = p.personRules().stream()
                .anyMatch(r -> r.subjectUserId().equals(senderId) && r.allow() && r.bypassQuietHours());
        if (bypassQuiet) return true;
        if (p.dndEnabled() && (p.dndUntil() == null || p.dndUntil().isAfter(now))) return false;
        if (p.quietHoursEnabled() && p.quietStart() != null && p.quietEnd() != null) {
            return !inWindow(now.atZone(zone(p.timezone())).toLocalTime(), p.quietStart(), p.quietEnd());
        }
        return true;
    }

    static boolean insideAnyWindow(PolicySnapshot p, Channel channel, ZonedDateTime local) {
        int today = local.getDayOfWeek().getValue();
        int yesterday = local.getDayOfWeek().minus(1).getValue();
        LocalTime t = local.toLocalTime();
        for (PolicySnapshot.ScheduleWindow w : p.windows()) {
            if (w.channel() != channel) continue;
            boolean overnight = !w.end().isAfter(w.start());
            if (w.dayOfWeek() == today) {
                if (!overnight && !t.isBefore(w.start()) && t.isBefore(w.end())) return true;
                if (overnight && !t.isBefore(w.start())) return true;
            }
            if (overnight && w.dayOfWeek() == yesterday && t.isBefore(w.end())) return true;
        }
        return false;
    }

    /** Time-of-day window; end <= start wraps past midnight. */
    static boolean inWindow(LocalTime t, LocalTime start, LocalTime end) {
        if (start.equals(end)) return true; // whole day
        if (start.isBefore(end)) return !t.isBefore(start) && t.isBefore(end);
        return !t.isBefore(start) || t.isBefore(end);
    }

    static ZoneId zone(String id) {
        try {
            return ZoneId.of(id == null ? "UTC" : id);
        } catch (DateTimeException e) {
            return ZoneOffset.UTC;
        }
    }
}
