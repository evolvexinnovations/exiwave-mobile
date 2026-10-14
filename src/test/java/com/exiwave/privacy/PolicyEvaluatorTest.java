package com.exiwave.privacy;

import org.junit.jupiter.api.Test;

import java.time.*;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

class PolicyEvaluatorTest {
    private static final UUID ME = UUID.randomUUID();
    private static final UUID SENDER = UUID.randomUUID();
    private static final PolicyEvaluator.Relationship STRANGER = new PolicyEvaluator.Relationship(false, false, false);
    private static final PolicyEvaluator.Relationship CONTACT = new PolicyEvaluator.Relationship(true, false, false);

    private static PolicySnapshot base(BasePolicy call, BasePolicy msg) {
        return new PolicySnapshot(ME, 7, call, msg, "ALLOW", false, false, false, null, null, false, null, "Asia/Kolkata", true, List.of(), List.of(), List.of());
    }

    private static PolicySnapshot with(PolicySnapshot p, List<PolicySnapshot.PersonRule> rules, List<PolicySnapshot.ScheduleWindow> windows,
                                       List<PolicySnapshot.TemporaryOverride> overrides, boolean callSched, boolean msgSched) {
        return new PolicySnapshot(p.userId(), p.version(), p.callBase(), p.messageBase(), p.unknownContactMode(), callSched, msgSched,
                p.quietHoursEnabled(), p.quietStart(), p.quietEnd(), p.dndEnabled(), p.dndUntil(), p.timezone(), p.readReceiptsEnabled(), rules, windows, overrides);
    }

    private static Instant at(String isoLocal, String zone) {
        return LocalDateTime.parse(isoLocal).atZone(ZoneId.of(zone)).toInstant();
    }

    @Test
    void selfIsDenied() {
        assertThat(PolicyEvaluator.evaluate(base(BasePolicy.EVERYONE, BasePolicy.EVERYONE), ME, CONTACT, Channel.CALL, Instant.now()).reason())
                .isEqualTo(Decision.Reason.SELF);
    }

    @Test
    void blockOverridesEverythingIncludingAllowRules() {
        var allow = new PolicySnapshot.PersonRule(SENDER, Channel.CALL, true, true, true);
        var p = with(base(BasePolicy.EVERYONE, BasePolicy.EVERYONE), List.of(allow), List.of(), List.of(), false, false);
        var d = PolicyEvaluator.evaluate(p, SENDER, new PolicyEvaluator.Relationship(true, true, false), Channel.CALL, Instant.now());
        assertThat(d.authorized()).isFalse();
        assertThat(d.reason()).isEqualTo(Decision.Reason.BLOCKED_BY_RECIPIENT);
        var d2 = PolicyEvaluator.evaluate(p, SENDER, new PolicyEvaluator.Relationship(true, false, true), Channel.CALL, Instant.now());
        assertThat(d2.reason()).isEqualTo(Decision.Reason.SENDER_BLOCKED_RECIPIENT);
    }

    @Test
    void basePolicies() {
        assertThat(PolicyEvaluator.evaluate(base(BasePolicy.NOBODY, BasePolicy.NOBODY), SENDER, CONTACT, Channel.CALL, Instant.now()).reason()).isEqualTo(Decision.Reason.BASE_NOBODY);
        assertThat(PolicyEvaluator.evaluate(base(BasePolicy.CONTACTS_ONLY, BasePolicy.EVERYONE), SENDER, STRANGER, Channel.CALL, Instant.now()).reason()).isEqualTo(Decision.Reason.NOT_A_CONTACT);
        assertThat(PolicyEvaluator.evaluate(base(BasePolicy.CONTACTS_ONLY, BasePolicy.EVERYONE), SENDER, CONTACT, Channel.CALL, Instant.now()).authorized()).isTrue();
        assertThat(PolicyEvaluator.evaluate(base(BasePolicy.SELECTED_PEOPLE_ONLY, BasePolicy.EVERYONE), SENDER, CONTACT, Channel.CALL, Instant.now()).reason()).isEqualTo(Decision.Reason.NOT_SELECTED);
        var selected = with(base(BasePolicy.SELECTED_PEOPLE_ONLY, BasePolicy.EVERYONE), List.of(new PolicySnapshot.PersonRule(SENDER, Channel.CALL, true, false, false)), List.of(), List.of(), false, false);
        assertThat(PolicyEvaluator.evaluate(selected, SENDER, STRANGER, Channel.CALL, Instant.now()).authorized()).isTrue();
        // Channels are independent: a CALL allow rule does not open MESSAGE.
        var msgSelected = with(base(BasePolicy.EVERYONE, BasePolicy.SELECTED_PEOPLE_ONLY), List.of(new PolicySnapshot.PersonRule(SENDER, Channel.CALL, true, false, false)), List.of(), List.of(), false, false);
        assertThat(PolicyEvaluator.evaluate(msgSelected, SENDER, CONTACT, Channel.MESSAGE, Instant.now()).reason()).isEqualTo(Decision.Reason.NOT_SELECTED);
    }

    @Test
    void personDenyBeatsBaseAllow() {
        var p = with(base(BasePolicy.EVERYONE, BasePolicy.EVERYONE), List.of(new PolicySnapshot.PersonRule(SENDER, Channel.MESSAGE, false, false, false)), List.of(), List.of(), false, false);
        assertThat(PolicyEvaluator.evaluate(p, SENDER, CONTACT, Channel.MESSAGE, Instant.now()).reason()).isEqualTo(Decision.Reason.PERSON_DENIED);
        assertThat(PolicyEvaluator.evaluate(p, SENDER, CONTACT, Channel.CALL, Instant.now()).authorized()).isTrue();
    }

    @Test
    void unknownContactsRejectedForMessagesOnly() {
        var p = new PolicySnapshot(ME, 1, BasePolicy.EVERYONE, BasePolicy.EVERYONE, "REJECT", false, false, false, null, null, false, null, "UTC", true, List.of(), List.of(), List.of());
        assertThat(PolicyEvaluator.evaluate(p, SENDER, STRANGER, Channel.MESSAGE, Instant.now()).reason()).isEqualTo(Decision.Reason.UNKNOWN_REJECTED);
        assertThat(PolicyEvaluator.evaluate(p, SENDER, CONTACT, Channel.MESSAGE, Instant.now()).authorized()).isTrue();
        assertThat(PolicyEvaluator.evaluate(p, SENDER, STRANGER, Channel.CALL, Instant.now()).authorized()).isTrue();
    }

    @Test
    void scheduleBoundariesInRecipientTimezone() {
        // Calls allowed Mon-Fri 09:00-17:00 IST
        var windows = new java.util.ArrayList<PolicySnapshot.ScheduleWindow>();
        for (int d = 1; d <= 5; d++) windows.add(new PolicySnapshot.ScheduleWindow(Channel.CALL, d, LocalTime.of(9, 0), LocalTime.of(17, 0)));
        var p = with(base(BasePolicy.EVERYONE, BasePolicy.EVERYONE), List.of(), windows, List.of(), true, false);
        // 2026-10-14 is a Wednesday
        assertThat(PolicyEvaluator.evaluate(p, SENDER, CONTACT, Channel.CALL, at("2026-10-14T09:00:00", "Asia/Kolkata")).authorized()).isTrue();
        assertThat(PolicyEvaluator.evaluate(p, SENDER, CONTACT, Channel.CALL, at("2026-10-14T16:59:59", "Asia/Kolkata")).authorized()).isTrue();
        assertThat(PolicyEvaluator.evaluate(p, SENDER, CONTACT, Channel.CALL, at("2026-10-14T17:00:00", "Asia/Kolkata")).reason()).isEqualTo(Decision.Reason.OUTSIDE_SCHEDULE);
        assertThat(PolicyEvaluator.evaluate(p, SENDER, CONTACT, Channel.CALL, at("2026-10-14T08:59:59", "Asia/Kolkata")).reason()).isEqualTo(Decision.Reason.OUTSIDE_SCHEDULE);
        // Saturday
        assertThat(PolicyEvaluator.evaluate(p, SENDER, CONTACT, Channel.CALL, at("2026-10-17T12:00:00", "Asia/Kolkata")).reason()).isEqualTo(Decision.Reason.OUTSIDE_SCHEDULE);
        // Same instant seen from a sender in New York is still evaluated in the recipient's zone
        assertThat(PolicyEvaluator.evaluate(p, SENDER, CONTACT, Channel.CALL, at("2026-10-14T23:30:00", "America/New_York")).authorized()).isTrue();
        // Messages are not schedule-restricted (message schedule disabled)
        assertThat(PolicyEvaluator.evaluate(p, SENDER, CONTACT, Channel.MESSAGE, at("2026-10-17T12:00:00", "Asia/Kolkata")).authorized()).isTrue();
    }

    @Test
    void overnightWindowSpillsIntoNextDay() {
        // Friday 22:00 → 02:00 (Saturday morning)
        var w = new PolicySnapshot.ScheduleWindow(Channel.MESSAGE, 5, LocalTime.of(22, 0), LocalTime.of(2, 0));
        var p = with(base(BasePolicy.EVERYONE, BasePolicy.EVERYONE), List.of(), List.of(w), List.of(), false, true);
        assertThat(PolicyEvaluator.evaluate(p, SENDER, CONTACT, Channel.MESSAGE, at("2026-10-16T22:00:00", "Asia/Kolkata")).authorized()).isTrue();   // Fri 22:00
        assertThat(PolicyEvaluator.evaluate(p, SENDER, CONTACT, Channel.MESSAGE, at("2026-10-16T23:59:00", "Asia/Kolkata")).authorized()).isTrue();
        assertThat(PolicyEvaluator.evaluate(p, SENDER, CONTACT, Channel.MESSAGE, at("2026-10-17T01:59:00", "Asia/Kolkata")).authorized()).isTrue();   // Sat 01:59
        assertThat(PolicyEvaluator.evaluate(p, SENDER, CONTACT, Channel.MESSAGE, at("2026-10-17T02:00:00", "Asia/Kolkata")).authorized()).isFalse();  // Sat 02:00
        assertThat(PolicyEvaluator.evaluate(p, SENDER, CONTACT, Channel.MESSAGE, at("2026-10-16T21:59:00", "Asia/Kolkata")).authorized()).isFalse();
        assertThat(PolicyEvaluator.evaluate(p, SENDER, CONTACT, Channel.MESSAGE, at("2026-10-18T01:00:00", "Asia/Kolkata")).authorized()).isFalse();  // Sun 01:00 (window was Fri only)
    }

    @Test
    void daylightSavingTransitionsFollowZoneRules() {
        // New York, Sunday 2026-03-08: 02:00 does not exist. Window Sun 02:30-04:00 resolves per zone rules.
        var w = new PolicySnapshot.ScheduleWindow(Channel.CALL, 7, LocalTime.of(2, 30), LocalTime.of(4, 0));
        var p = new PolicySnapshot(ME, 1, BasePolicy.EVERYONE, BasePolicy.EVERYONE, "ALLOW", true, false, false, null, null, false, null, "America/New_York", true, List.of(), List.of(w), List.of());
        Instant threeThirty = ZonedDateTime.of(2026, 3, 8, 3, 30, 0, 0, ZoneId.of("America/New_York")).toInstant();
        assertThat(PolicyEvaluator.evaluate(p, SENDER, CONTACT, Channel.CALL, threeThirty).authorized()).isTrue();
        Instant oneThirty = ZonedDateTime.of(2026, 3, 8, 1, 30, 0, 0, ZoneId.of("America/New_York")).toInstant();
        assertThat(PolicyEvaluator.evaluate(p, SENDER, CONTACT, Channel.CALL, oneThirty).authorized()).isFalse();
        // Fall back 2026-11-01: 01:30 happens twice; both instants are inside a 01:00-02:00 window.
        var w2 = new PolicySnapshot.ScheduleWindow(Channel.CALL, 7, LocalTime.of(1, 0), LocalTime.of(2, 0));
        var p2 = new PolicySnapshot(ME, 1, BasePolicy.EVERYONE, BasePolicy.EVERYONE, "ALLOW", true, false, false, null, null, false, null, "America/New_York", true, List.of(), List.of(w2), List.of());
        ZonedDateTime first = ZonedDateTime.of(2026, 11, 1, 1, 30, 0, 0, ZoneId.of("America/New_York")).withEarlierOffsetAtOverlap();
        ZonedDateTime second = first.withLaterOffsetAtOverlap();
        assertThat(second.toInstant()).isAfter(first.toInstant());
        assertThat(PolicyEvaluator.evaluate(p2, SENDER, CONTACT, Channel.CALL, first.toInstant()).authorized()).isTrue();
        assertThat(PolicyEvaluator.evaluate(p2, SENDER, CONTACT, Channel.CALL, second.toInstant()).authorized()).isTrue();
    }

    @Test
    void bypassScheduleExceptionNeverOverridesBlock() {
        var w = new PolicySnapshot.ScheduleWindow(Channel.CALL, 1, LocalTime.of(9, 0), LocalTime.of(10, 0));
        var rule = new PolicySnapshot.PersonRule(SENDER, Channel.CALL, true, true, false);
        var p = with(base(BasePolicy.CONTACTS_ONLY, BasePolicy.EVERYONE), List.of(rule), List.of(w), List.of(), true, false);
        Instant sundayNight = at("2026-10-18T23:00:00", "Asia/Kolkata");
        assertThat(PolicyEvaluator.evaluate(p, SENDER, CONTACT, Channel.CALL, sundayNight).authorized()).isTrue();
        assertThat(PolicyEvaluator.evaluate(p, SENDER, new PolicyEvaluator.Relationship(true, true, false), Channel.CALL, sundayNight).reason()).isEqualTo(Decision.Reason.BLOCKED_BY_RECIPIENT);
        // Without bypass, outside the window: denied
        var noBypass = with(base(BasePolicy.CONTACTS_ONLY, BasePolicy.EVERYONE), List.of(new PolicySnapshot.PersonRule(SENDER, Channel.CALL, true, false, false)), List.of(w), List.of(), true, false);
        assertThat(PolicyEvaluator.evaluate(noBypass, SENDER, CONTACT, Channel.CALL, sundayNight).reason()).isEqualTo(Decision.Reason.OUTSIDE_SCHEDULE);
    }

    @Test
    void temporaryOverrides() {
        Instant now = at("2026-10-14T12:00:00", "Asia/Kolkata");
        var w = new PolicySnapshot.ScheduleWindow(Channel.CALL, 3, LocalTime.of(20, 0), LocalTime.of(21, 0));
        var open = new PolicySnapshot.TemporaryOverride(UUID.randomUUID(), Channel.CALL, "OPEN", now.plusSeconds(3600));
        var p = with(base(BasePolicy.EVERYONE, BasePolicy.EVERYONE), List.of(), List.of(w), List.of(open), true, false);
        assertThat(PolicyEvaluator.evaluate(p, SENDER, CONTACT, Channel.CALL, now).authorized()).isTrue();
        var expiredOpen = new PolicySnapshot.TemporaryOverride(UUID.randomUUID(), Channel.CALL, "OPEN", now.minusSeconds(1));
        var p2 = with(base(BasePolicy.EVERYONE, BasePolicy.EVERYONE), List.of(), List.of(w), List.of(expiredOpen), true, false);
        assertThat(PolicyEvaluator.evaluate(p2, SENDER, CONTACT, Channel.CALL, now).reason()).isEqualTo(Decision.Reason.OUTSIDE_SCHEDULE);
        var closed = new PolicySnapshot.TemporaryOverride(UUID.randomUUID(), Channel.MESSAGE, "CLOSED", now.plusSeconds(3600));
        var p3 = with(base(BasePolicy.EVERYONE, BasePolicy.EVERYONE), List.of(new PolicySnapshot.PersonRule(SENDER, Channel.MESSAGE, true, true, false)), List.of(), List.of(closed), false, false);
        assertThat(PolicyEvaluator.evaluate(p3, SENDER, CONTACT, Channel.MESSAGE, now).authorized()).isTrue();   // bypass exception
        assertThat(PolicyEvaluator.evaluate(p3, UUID.randomUUID(), CONTACT, Channel.MESSAGE, now).reason()).isEqualTo(Decision.Reason.OVERRIDE_CLOSED);
    }

    @Test
    void quietHoursSuppressNotificationsButAcceptMessages() {
        var p = new PolicySnapshot(ME, 1, BasePolicy.EVERYONE, BasePolicy.EVERYONE, "ALLOW", false, false, true, LocalTime.of(22, 0), LocalTime.of(7, 0), false, null, "Asia/Kolkata", true, List.of(), List.of(), List.of());
        var d = PolicyEvaluator.evaluate(p, SENDER, CONTACT, Channel.MESSAGE, at("2026-10-14T23:30:00", "Asia/Kolkata"));
        assertThat(d.authorized()).isTrue();
        assertThat(d.notifyAllowed()).isFalse();
        assertThat(d.reason()).isEqualTo(Decision.Reason.QUIET_HOURS);
        var day = PolicyEvaluator.evaluate(p, SENDER, CONTACT, Channel.MESSAGE, at("2026-10-14T12:00:00", "Asia/Kolkata"));
        assertThat(day.notifyAllowed()).isTrue();
        var call = PolicyEvaluator.evaluate(p, SENDER, CONTACT, Channel.CALL, at("2026-10-14T06:59:00", "Asia/Kolkata"));
        assertThat(call.authorized()).isTrue();
        assertThat(call.notifyAllowed()).isFalse();
        // bypass quiet hours
        var vip = with(p, List.of(new PolicySnapshot.PersonRule(SENDER, Channel.MESSAGE, true, false, true)), List.of(), List.of(), false, false);
        assertThat(PolicyEvaluator.evaluate(vip, SENDER, CONTACT, Channel.MESSAGE, at("2026-10-14T23:30:00", "Asia/Kolkata")).notifyAllowed()).isTrue();
    }

    @Test
    void doNotDisturbRejectsCallsAndSilencesMessages() {
        Instant now = Instant.parse("2026-10-14T10:00:00Z");
        var p = new PolicySnapshot(ME, 1, BasePolicy.EVERYONE, BasePolicy.EVERYONE, "ALLOW", false, false, false, null, null, true, now.plusSeconds(600), "UTC", true, List.of(), List.of(), List.of());
        var callDnd = PolicyEvaluator.evaluate(p, SENDER, CONTACT, Channel.CALL, now);
        assertThat(callDnd.reason()).isEqualTo(Decision.Reason.DO_NOT_DISTURB);
        assertThat(callDnd.authorized()).isFalse();   // CALL under DND is a hard deny, not a silent allow
        var m = PolicyEvaluator.evaluate(p, SENDER, CONTACT, Channel.MESSAGE, now);
        assertThat(m.authorized()).isTrue();
        assertThat(m.notifyAllowed()).isFalse();
        assertThat(PolicyEvaluator.evaluate(p, SENDER, CONTACT, Channel.CALL, now.plusSeconds(601)).authorized()).isTrue();
        assertThat(PolicyEvaluator.notifyNow(p, SENDER, now)).isFalse();
        assertThat(PolicyEvaluator.notifyNow(p, SENDER, now.plusSeconds(601))).isTrue();
    }

    @Test
    void decisionCarriesPolicyVersion() {
        assertThat(PolicyEvaluator.evaluate(base(BasePolicy.EVERYONE, BasePolicy.EVERYONE), SENDER, CONTACT, Channel.CALL, Instant.now()).policyVersion()).isEqualTo(7);
    }

    @Test
    void inWindowHelper() {
        assertThat(PolicyEvaluator.inWindow(LocalTime.of(23, 0), LocalTime.of(22, 0), LocalTime.of(7, 0))).isTrue();
        assertThat(PolicyEvaluator.inWindow(LocalTime.of(6, 59), LocalTime.of(22, 0), LocalTime.of(7, 0))).isTrue();
        assertThat(PolicyEvaluator.inWindow(LocalTime.of(7, 0), LocalTime.of(22, 0), LocalTime.of(7, 0))).isFalse();
        assertThat(PolicyEvaluator.inWindow(LocalTime.of(12, 0), LocalTime.of(9, 0), LocalTime.of(9, 0))).isTrue();
        // start < end (daytime window): inclusive start, exclusive end
        assertThat(PolicyEvaluator.inWindow(LocalTime.of(9, 0), LocalTime.of(9, 0), LocalTime.of(17, 0))).isTrue();
        assertThat(PolicyEvaluator.inWindow(LocalTime.of(8, 59), LocalTime.of(9, 0), LocalTime.of(17, 0))).isFalse();
        assertThat(PolicyEvaluator.inWindow(LocalTime.of(17, 0), LocalTime.of(9, 0), LocalTime.of(17, 0))).isFalse();
        // overnight: before the end is inside
        assertThat(PolicyEvaluator.inWindow(LocalTime.of(2, 0), LocalTime.of(22, 0), LocalTime.of(7, 0))).isTrue();
        assertThat(PolicyEvaluator.inWindow(LocalTime.of(21, 0), LocalTime.of(22, 0), LocalTime.of(7, 0))).isFalse();
    }

    @Test
    void explicitAllowRuleOpensRestrictiveBasePolicies() {
        // CONTACTS_ONLY: a stranger with an explicit allow rule gets through.
        var allowCall = new PolicySnapshot.PersonRule(SENDER, Channel.CALL, true, false, false);
        var contacts = with(base(BasePolicy.CONTACTS_ONLY, BasePolicy.EVERYONE), List.of(allowCall), List.of(), List.of(), false, false);
        assertThat(PolicyEvaluator.evaluate(contacts, SENDER, STRANGER, Channel.CALL, Instant.now()).authorized()).isTrue();
        // EVERYONE + unknownContactMode REJECT: a stranger with an explicit MESSAGE allow rule gets through.
        var allowMsg = new PolicySnapshot.PersonRule(SENDER, Channel.MESSAGE, true, false, false);
        var rejectUnknown = new PolicySnapshot(ME, 1, BasePolicy.EVERYONE, BasePolicy.EVERYONE, "REJECT", false, false,
                false, null, null, false, null, "UTC", true, List.of(allowMsg), List.of(), List.of());
        assertThat(PolicyEvaluator.evaluate(rejectUnknown, SENDER, STRANGER, Channel.MESSAGE, Instant.now()).authorized()).isTrue();
    }

    @Test
    void dndBypassLetsVipCallsThrough() {
        Instant now = Instant.parse("2026-10-14T10:00:00Z");
        var vipRule = new PolicySnapshot.PersonRule(SENDER, Channel.CALL, true, false, true); // bypassQuietHours
        var p = new PolicySnapshot(ME, 1, BasePolicy.EVERYONE, BasePolicy.EVERYONE, "ALLOW", false, false, false, null, null,
                true, now.plusSeconds(600), "UTC", true, List.of(vipRule), List.of(), List.of());
        assertThat(PolicyEvaluator.evaluate(p, SENDER, CONTACT, Channel.CALL, now).authorized()).isTrue();      // bypass beats DND
        // A different (non-VIP) caller is still rejected by DND.
        assertThat(PolicyEvaluator.evaluate(p, UUID.randomUUID(), CONTACT, Channel.CALL, now).reason()).isEqualTo(Decision.Reason.DO_NOT_DISTURB);
    }

    @Test
    void openOverrideSuspendsScheduleWindow() {
        Instant now = at("2026-10-14T23:00:00", "Asia/Kolkata"); // Wednesday night, outside a 09-17 window
        var w = new PolicySnapshot.ScheduleWindow(Channel.CALL, 3, LocalTime.of(9, 0), LocalTime.of(17, 0));
        var open = new PolicySnapshot.TemporaryOverride(UUID.randomUUID(), Channel.CALL, "OPEN", now.plusSeconds(3600));
        var opened = with(base(BasePolicy.EVERYONE, BasePolicy.EVERYONE), List.of(), List.of(w), List.of(open), true, false);
        assertThat(PolicyEvaluator.evaluate(opened, SENDER, CONTACT, Channel.CALL, now).authorized()).isTrue();
        // Without the OPEN override the same instant is outside the schedule.
        var closedSched = with(base(BasePolicy.EVERYONE, BasePolicy.EVERYONE), List.of(), List.of(w), List.of(), true, false);
        assertThat(PolicyEvaluator.evaluate(closedSched, SENDER, CONTACT, Channel.CALL, now).reason()).isEqualTo(Decision.Reason.OUTSIDE_SCHEDULE);
    }

    @Test
    void notifyNowAppliesDndQuietHoursAndBypass() {
        Instant day = at("2026-10-14T12:00:00", "Asia/Kolkata");
        Instant night = at("2026-10-14T23:30:00", "Asia/Kolkata");
        // Plain: nothing suppresses notifications.
        var plain = base(BasePolicy.EVERYONE, BasePolicy.EVERYONE);
        assertThat(PolicyEvaluator.notifyNow(plain, SENDER, day)).isTrue();
        // Quiet hours 22:00-07:00: suppressed at night, allowed by day.
        var quiet = new PolicySnapshot(ME, 1, BasePolicy.EVERYONE, BasePolicy.EVERYONE, "ALLOW", false, false, true,
                LocalTime.of(22, 0), LocalTime.of(7, 0), false, null, "Asia/Kolkata", true, List.of(), List.of(), List.of());
        assertThat(PolicyEvaluator.notifyNow(quiet, SENDER, night)).isFalse();
        assertThat(PolicyEvaluator.notifyNow(quiet, SENDER, day)).isTrue();
        // A bypassQuietHours rule wins even during quiet hours (and even if DND were on).
        var vip = new PolicySnapshot.PersonRule(SENDER, Channel.MESSAGE, true, false, true);
        var quietVip = with(quiet, List.of(vip), List.of(), List.of(), false, false);
        assertThat(PolicyEvaluator.notifyNow(quietVip, SENDER, night)).isTrue();
        assertThat(PolicyEvaluator.notifyNow(quietVip, UUID.randomUUID(), night)).isFalse(); // non-VIP still suppressed
        // DND with no expiry suppresses; an expired DND does not.
        var dndForever = new PolicySnapshot(ME, 1, BasePolicy.EVERYONE, BasePolicy.EVERYONE, "ALLOW", false, false, false,
                null, null, true, null, "UTC", true, List.of(), List.of(), List.of());
        assertThat(PolicyEvaluator.notifyNow(dndForever, SENDER, day)).isFalse();
    }

    @Test
    void scheduleIgnoresWindowsForOtherChannel() {
        // A MESSAGE window must not satisfy a CALL schedule check, and vice versa.
        var msgWindow = new PolicySnapshot.ScheduleWindow(Channel.MESSAGE, 3, LocalTime.of(0, 0), LocalTime.of(23, 59));
        var p = with(base(BasePolicy.EVERYONE, BasePolicy.EVERYONE), List.of(), List.of(msgWindow), List.of(), true, false);
        // Wednesday noon: the only window is for MESSAGE, so CALL is outside its (empty) schedule.
        assertThat(PolicyEvaluator.evaluate(p, SENDER, CONTACT, Channel.CALL, at("2026-10-14T12:00:00", "Asia/Kolkata")).reason())
                .isEqualTo(Decision.Reason.OUTSIDE_SCHEDULE);
    }

    @Test
    void zoneFallsBackToUtcOnBadInput() {
        assertThat(PolicyEvaluator.zone("Asia/Kolkata")).isEqualTo(ZoneId.of("Asia/Kolkata"));
        assertThat(PolicyEvaluator.zone(null)).isEqualTo(ZoneId.of("UTC"));     // null → explicit UTC region
        assertThat(PolicyEvaluator.zone("Not/AZone")).isEqualTo(ZoneOffset.UTC); // invalid → UTC offset fallback
    }
}
