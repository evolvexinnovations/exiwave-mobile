package com.exiwave.privacy;

import org.junit.jupiter.api.Test;

import java.time.*;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Targeted tests written from surviving PIT mutants of {@link PolicyEvaluator}: per-person rule
 * matching (right sender AND right channel), temporary overrides (channel, expiry, mode), the
 * VIDEO_CALL specialisation, DND / quiet-hours switches and the notification-only path.
 */
class PolicyEvaluatorMutationTest {
    private static final UUID ME = UUID.randomUUID();
    private static final UUID SENDER = UUID.randomUUID();
    private static final UUID OTHER = UUID.randomUUID();
    private static final PolicyEvaluator.Relationship CONTACT = new PolicyEvaluator.Relationship(true, false, false);
    private static final PolicyEvaluator.Relationship STRANGER = new PolicyEvaluator.Relationship(false, false, false);
    private static final Instant NOON = LocalDateTime.parse("2026-10-21T12:00:00").atZone(ZoneId.of("UTC")).toInstant(); // Wednesday

    private static PolicySnapshot policy(BasePolicy call, BasePolicy msg, String unknown, boolean callSched, boolean quiet, LocalTime qs, LocalTime qe,
                                         boolean dnd, Instant dndUntil, List<PolicySnapshot.PersonRule> rules,
                                         List<PolicySnapshot.ScheduleWindow> windows, List<PolicySnapshot.TemporaryOverride> overrides) {
        return new PolicySnapshot(ME, 3, call, msg, unknown, callSched, false, quiet, qs, qe, dnd, dndUntil, "UTC", true, rules, windows, overrides);
    }

    private static PolicySnapshot open() {
        return policy(BasePolicy.EVERYONE, BasePolicy.EVERYONE, "ALLOW", false, false, null, null, false, null, List.of(), List.of(), List.of());
    }

    private static PolicySnapshot withRules(PolicySnapshot p, PolicySnapshot.PersonRule... r) {
        return new PolicySnapshot(p.userId(), p.version(), p.callBase(), p.messageBase(), p.unknownContactMode(), p.callScheduleEnabled(), p.messageScheduleEnabled(),
                p.quietHoursEnabled(), p.quietStart(), p.quietEnd(), p.dndEnabled(), p.dndUntil(), p.timezone(), p.readReceiptsEnabled(), List.of(r), p.windows(), p.overrides());
    }

    private static PolicySnapshot withOverrides(PolicySnapshot p, PolicySnapshot.TemporaryOverride... o) {
        return new PolicySnapshot(p.userId(), p.version(), p.callBase(), p.messageBase(), p.unknownContactMode(), p.callScheduleEnabled(), p.messageScheduleEnabled(),
                p.quietHoursEnabled(), p.quietStart(), p.quietEnd(), p.dndEnabled(), p.dndUntil(), p.timezone(), p.readReceiptsEnabled(), p.personRules(), p.windows(), List.of(o));
    }

    private static Decision eval(PolicySnapshot p, UUID sender, PolicyEvaluator.Relationship rel, Channel ch) {
        return PolicyEvaluator.evaluate(p, sender, rel, ch, NOON);
    }

    // ---- person rules must match the sender AND the channel ----

    @Test
    void denyRuleForAnotherPerson_doesNotAffectSender() {
        var p = withRules(open(), new PolicySnapshot.PersonRule(OTHER, Channel.CALL, false, false, false));
        assertThat(eval(p, SENDER, CONTACT, Channel.CALL).authorized()).isTrue();
        assertThat(eval(p, OTHER, CONTACT, Channel.CALL).reason()).isEqualTo(Decision.Reason.PERSON_DENIED);
    }

    @Test
    void allowRuleForAnotherPerson_doesNotSelectSender() {
        var base = policy(BasePolicy.SELECTED_PEOPLE_ONLY, BasePolicy.EVERYONE, "ALLOW", false, false, null, null, false, null, List.of(), List.of(), List.of());
        var p = withRules(base, new PolicySnapshot.PersonRule(OTHER, Channel.CALL, true, false, false));
        assertThat(eval(p, SENDER, CONTACT, Channel.CALL).reason()).isEqualTo(Decision.Reason.NOT_SELECTED);
        assertThat(eval(p, OTHER, STRANGER, Channel.CALL).authorized()).isTrue();
    }

    @Test
    void explicitAllowRule_bypassFlagsOnlyApplyWhenAllowIsTrue() {
        // a rule with allow=false short-circuits to PERSON_DENIED before bypass flags matter
        var p = withRules(open(), new PolicySnapshot.PersonRule(SENDER, Channel.CALL, false, true, true));
        assertThat(eval(p, SENDER, CONTACT, Channel.CALL).reason()).isEqualTo(Decision.Reason.PERSON_DENIED);
    }

    @Test
    void unknownRejected_butExplicitAllowRuleLetsStrangerIn() {
        var base = policy(BasePolicy.EVERYONE, BasePolicy.EVERYONE, "REJECT", false, false, null, null, false, null, List.of(), List.of(), List.of());
        assertThat(eval(base, SENDER, STRANGER, Channel.MESSAGE).reason()).isEqualTo(Decision.Reason.UNKNOWN_REJECTED);
        var allowed = withRules(base, new PolicySnapshot.PersonRule(SENDER, Channel.MESSAGE, true, false, false));
        assertThat(eval(allowed, SENDER, STRANGER, Channel.MESSAGE).authorized()).isTrue();
        // an allow rule on a different channel is not an explicit allow for messages
        var wrongChannel = withRules(base, new PolicySnapshot.PersonRule(SENDER, Channel.CALL, true, false, false));
        assertThat(eval(wrongChannel, SENDER, STRANGER, Channel.MESSAGE).reason()).isEqualTo(Decision.Reason.UNKNOWN_REJECTED);
        // unknownContactMode ALLOW lets strangers message
        assertThat(eval(open(), SENDER, STRANGER, Channel.MESSAGE).authorized()).isTrue();
    }

    // ---- temporary overrides ----

    @Test
    void closedOverride_deniesOnlyItsChannel_andOnlyUntilExpiry() {
        var closedCall = new PolicySnapshot.TemporaryOverride(UUID.randomUUID(), Channel.CALL, "CLOSED", NOON.plus(Duration.ofHours(1)));
        var p = withOverrides(open(), closedCall);
        assertThat(eval(p, SENDER, CONTACT, Channel.CALL).reason()).isEqualTo(Decision.Reason.OVERRIDE_CLOSED);
        assertThat(eval(p, SENDER, CONTACT, Channel.MESSAGE).authorized()).isTrue();
        var expired = withOverrides(open(), new PolicySnapshot.TemporaryOverride(UUID.randomUUID(), Channel.CALL, "CLOSED", NOON.minusSeconds(1)));
        assertThat(eval(expired, SENDER, CONTACT, Channel.CALL).authorized()).isTrue();
        var ending = withOverrides(open(), new PolicySnapshot.TemporaryOverride(UUID.randomUUID(), Channel.CALL, "CLOSED", NOON));
        assertThat(eval(ending, SENDER, CONTACT, Channel.CALL).authorized()).as("until is exclusive").isTrue();
    }

    @Test
    void closedOverride_isBypassedByScheduleBypassRule() {
        var closed = withOverrides(open(), new PolicySnapshot.TemporaryOverride(UUID.randomUUID(), Channel.CALL, "CLOSED", NOON.plus(Duration.ofHours(1))));
        var vip = withRules(closed, new PolicySnapshot.PersonRule(SENDER, Channel.CALL, true, true, false));
        assertThat(eval(vip, SENDER, CONTACT, Channel.CALL).authorized()).isTrue();
        var plainAllow = withRules(closed, new PolicySnapshot.PersonRule(SENDER, Channel.CALL, true, false, false));
        assertThat(eval(plainAllow, SENDER, CONTACT, Channel.CALL).reason()).isEqualTo(Decision.Reason.OVERRIDE_CLOSED);
    }

    @Test
    void openOverride_ignoresScheduleOnlyOnItsOwnChannel() {
        // Schedule enabled with NO windows => always outside schedule.
        var sched = policy(BasePolicy.EVERYONE, BasePolicy.EVERYONE, "ALLOW", true, false, null, null, false, null, List.of(), List.of(), List.of());
        assertThat(eval(sched, SENDER, CONTACT, Channel.CALL).reason()).isEqualTo(Decision.Reason.OUTSIDE_SCHEDULE);
        var open = withOverrides(sched, new PolicySnapshot.TemporaryOverride(UUID.randomUUID(), Channel.CALL, "OPEN", NOON.plus(Duration.ofHours(1))));
        assertThat(eval(open, SENDER, CONTACT, Channel.CALL).authorized()).isTrue();
        var otherChannel = withOverrides(sched, new PolicySnapshot.TemporaryOverride(UUID.randomUUID(), Channel.MESSAGE, "OPEN", NOON.plus(Duration.ofHours(1))));
        assertThat(eval(otherChannel, SENDER, CONTACT, Channel.CALL).reason()).isEqualTo(Decision.Reason.OUTSIDE_SCHEDULE);
        var expiredOpen = withOverrides(sched, new PolicySnapshot.TemporaryOverride(UUID.randomUUID(), Channel.CALL, "OPEN", NOON.minusSeconds(5)));
        assertThat(eval(expiredOpen, SENDER, CONTACT, Channel.CALL).reason()).isEqualTo(Decision.Reason.OUTSIDE_SCHEDULE);
        var bypass = withRules(sched, new PolicySnapshot.PersonRule(SENDER, Channel.CALL, true, true, false));
        assertThat(eval(bypass, SENDER, CONTACT, Channel.CALL).authorized()).isTrue();
    }

    // ---- DND / quiet hours ----

    @Test
    void dnd_blocksCalls_silencesMessages_untilItEnds() {
        var forever = policy(BasePolicy.EVERYONE, BasePolicy.EVERYONE, "ALLOW", false, false, null, null, true, null, List.of(), List.of(), List.of());
        assertThat(eval(forever, SENDER, CONTACT, Channel.CALL).reason()).isEqualTo(Decision.Reason.DO_NOT_DISTURB);
        assertThat(eval(forever, SENDER, CONTACT, Channel.CALL).authorized()).isFalse();
        var msg = eval(forever, SENDER, CONTACT, Channel.MESSAGE);
        assertThat(msg.authorized()).isTrue();
        assertThat(msg.notifyAllowed()).isFalse();
        var future = policy(BasePolicy.EVERYONE, BasePolicy.EVERYONE, "ALLOW", false, false, null, null, true, NOON.plusSeconds(60), List.of(), List.of(), List.of());
        assertThat(eval(future, SENDER, CONTACT, Channel.CALL).reason()).isEqualTo(Decision.Reason.DO_NOT_DISTURB);
        var past = policy(BasePolicy.EVERYONE, BasePolicy.EVERYONE, "ALLOW", false, false, null, null, true, NOON.minusSeconds(60), List.of(), List.of(), List.of());
        assertThat(eval(past, SENDER, CONTACT, Channel.CALL).authorized()).isTrue();
        var off = policy(BasePolicy.EVERYONE, BasePolicy.EVERYONE, "ALLOW", false, false, null, null, false, null, List.of(), List.of(), List.of());
        assertThat(eval(off, SENDER, CONTACT, Channel.CALL).notifyAllowed()).isTrue();
    }

    @Test
    void dnd_isBypassedByQuietBypassRule_onlyWhenAllowed() {
        var dnd = policy(BasePolicy.EVERYONE, BasePolicy.EVERYONE, "ALLOW", false, false, null, null, true, null, List.of(), List.of(), List.of());
        var vip = withRules(dnd, new PolicySnapshot.PersonRule(SENDER, Channel.CALL, true, false, true));
        assertThat(eval(vip, SENDER, CONTACT, Channel.CALL).authorized()).isTrue();
        var noBypass = withRules(dnd, new PolicySnapshot.PersonRule(SENDER, Channel.CALL, true, true, false));
        assertThat(eval(noBypass, SENDER, CONTACT, Channel.CALL).reason()).isEqualTo(Decision.Reason.DO_NOT_DISTURB);
    }

    @Test
    void quietHours_silenceButAllow_requireAllThreeSettings() {
        var q = policy(BasePolicy.EVERYONE, BasePolicy.EVERYONE, "ALLOW", false, true, LocalTime.of(11, 0), LocalTime.of(13, 0), false, null, List.of(), List.of(), List.of());
        var d = eval(q, SENDER, CONTACT, Channel.MESSAGE);
        assertThat(d.authorized()).isTrue();
        assertThat(d.notifyAllowed()).isFalse();
        assertThat(d.reason()).isEqualTo(Decision.Reason.QUIET_HOURS);
        var disabled = policy(BasePolicy.EVERYONE, BasePolicy.EVERYONE, "ALLOW", false, false, LocalTime.of(11, 0), LocalTime.of(13, 0), false, null, List.of(), List.of(), List.of());
        assertThat(eval(disabled, SENDER, CONTACT, Channel.MESSAGE).notifyAllowed()).isTrue();
        var noStart = policy(BasePolicy.EVERYONE, BasePolicy.EVERYONE, "ALLOW", false, true, null, LocalTime.of(13, 0), false, null, List.of(), List.of(), List.of());
        assertThat(eval(noStart, SENDER, CONTACT, Channel.MESSAGE).notifyAllowed()).isTrue();
        var noEnd = policy(BasePolicy.EVERYONE, BasePolicy.EVERYONE, "ALLOW", false, true, LocalTime.of(11, 0), null, false, null, List.of(), List.of(), List.of());
        assertThat(eval(noEnd, SENDER, CONTACT, Channel.MESSAGE).notifyAllowed()).isTrue();
        var vip = withRules(q, new PolicySnapshot.PersonRule(SENDER, Channel.MESSAGE, true, false, true));
        assertThat(eval(vip, SENDER, CONTACT, Channel.MESSAGE).notifyAllowed()).isTrue();
        var outside = policy(BasePolicy.EVERYONE, BasePolicy.EVERYONE, "ALLOW", false, true, LocalTime.of(20, 0), LocalTime.of(22, 0), false, null, List.of(), List.of(), List.of());
        assertThat(eval(outside, SENDER, CONTACT, Channel.MESSAGE).notifyAllowed()).isTrue();
    }

    // ---- VIDEO_CALL ----

    @Test
    void videoCall_inheritsCallDenials() {
        var nobody = policy(BasePolicy.NOBODY, BasePolicy.EVERYONE, "ALLOW", false, false, null, null, false, null, List.of(), List.of(), List.of());
        assertThat(eval(nobody, SENDER, CONTACT, Channel.VIDEO_CALL).reason()).isEqualTo(Decision.Reason.BASE_NOBODY);
        assertThat(eval(open(), SENDER, CONTACT, Channel.VIDEO_CALL).authorized()).isTrue();
        var self = eval(open(), ME, CONTACT, Channel.VIDEO_CALL);
        assertThat(self.reason()).isEqualTo(Decision.Reason.SELF);
    }

    @Test
    void videoCall_personRuleDeniesVideoOnly() {
        var p = withRules(open(), new PolicySnapshot.PersonRule(SENDER, Channel.VIDEO_CALL, false, false, false));
        assertThat(eval(p, SENDER, CONTACT, Channel.VIDEO_CALL).reason()).isEqualTo(Decision.Reason.PERSON_DENIED);
        assertThat(eval(p, SENDER, CONTACT, Channel.CALL).authorized()).as("audio still allowed").isTrue();
        assertThat(eval(p, OTHER, CONTACT, Channel.VIDEO_CALL).authorized()).as("rule is per person").isTrue();
        var onCallOnly = withRules(open(), new PolicySnapshot.PersonRule(SENDER, Channel.CALL, true, false, false));
        assertThat(eval(onCallOnly, SENDER, CONTACT, Channel.VIDEO_CALL).authorized()).isTrue();
    }

    @Test
    void videoCall_personWindow_isEnforcedInRecipientTimezone() {
        var window = new PolicySnapshot.PersonRule(SENDER, Channel.VIDEO_CALL, true, false, false, LocalTime.of(18, 0), LocalTime.of(21, 0));
        var p = withRules(open(), window);
        assertThat(eval(p, SENDER, CONTACT, Channel.VIDEO_CALL).reason()).isEqualTo(Decision.Reason.PERSON_OUTSIDE_WINDOW); // 12:00 UTC
        var evening = LocalDateTime.parse("2026-10-21T19:30:00").atZone(ZoneId.of("UTC")).toInstant();
        assertThat(PolicyEvaluator.evaluate(p, SENDER, CONTACT, Channel.VIDEO_CALL, evening).authorized()).isTrue();
        // allow rule without window never restricts
        var noWindow = withRules(open(), new PolicySnapshot.PersonRule(SENDER, Channel.VIDEO_CALL, true, false, false));
        assertThat(eval(noWindow, SENDER, CONTACT, Channel.VIDEO_CALL).authorized()).isTrue();
    }

    @Test
    void videoCall_closedOverride_blocksVideoUntilExpiry() {
        var closed = withOverrides(open(), new PolicySnapshot.TemporaryOverride(UUID.randomUUID(), Channel.VIDEO_CALL, "CLOSED", NOON.plusSeconds(600)));
        assertThat(eval(closed, SENDER, CONTACT, Channel.VIDEO_CALL).reason()).isEqualTo(Decision.Reason.OVERRIDE_CLOSED);
        assertThat(eval(closed, SENDER, CONTACT, Channel.CALL).authorized()).isTrue();
        var expired = withOverrides(open(), new PolicySnapshot.TemporaryOverride(UUID.randomUUID(), Channel.VIDEO_CALL, "CLOSED", NOON.minusSeconds(1)));
        assertThat(eval(expired, SENDER, CONTACT, Channel.VIDEO_CALL).authorized()).isTrue();
        var openMode = withOverrides(open(), new PolicySnapshot.TemporaryOverride(UUID.randomUUID(), Channel.VIDEO_CALL, "OPEN", NOON.plusSeconds(600)));
        assertThat(eval(openMode, SENDER, CONTACT, Channel.VIDEO_CALL).authorized()).isTrue();
        var closedMsg = withOverrides(open(), new PolicySnapshot.TemporaryOverride(UUID.randomUUID(), Channel.MESSAGE, "CLOSED", NOON.plusSeconds(600)));
        assertThat(eval(closedMsg, SENDER, CONTACT, Channel.VIDEO_CALL).authorized()).isTrue();
    }

    // ---- notifyNow ----

    @Test
    void notifyNow_respectsDndQuietAndBypass() {
        var plain = open();
        assertThat(PolicyEvaluator.notifyNow(plain, SENDER, NOON)).isTrue();
        var dnd = policy(BasePolicy.EVERYONE, BasePolicy.EVERYONE, "ALLOW", false, false, null, null, true, null, List.of(), List.of(), List.of());
        assertThat(PolicyEvaluator.notifyNow(dnd, SENDER, NOON)).isFalse();
        var dndEnded = policy(BasePolicy.EVERYONE, BasePolicy.EVERYONE, "ALLOW", false, false, null, null, true, NOON.minusSeconds(1), List.of(), List.of(), List.of());
        assertThat(PolicyEvaluator.notifyNow(dndEnded, SENDER, NOON)).isTrue();
        var quiet = policy(BasePolicy.EVERYONE, BasePolicy.EVERYONE, "ALLOW", false, true, LocalTime.of(11, 0), LocalTime.of(13, 0), false, null, List.of(), List.of(), List.of());
        assertThat(PolicyEvaluator.notifyNow(quiet, SENDER, NOON)).isFalse();
        var quietOff = policy(BasePolicy.EVERYONE, BasePolicy.EVERYONE, "ALLOW", false, false, LocalTime.of(11, 0), LocalTime.of(13, 0), false, null, List.of(), List.of(), List.of());
        assertThat(PolicyEvaluator.notifyNow(quietOff, SENDER, NOON)).isTrue();
        var noEnd = policy(BasePolicy.EVERYONE, BasePolicy.EVERYONE, "ALLOW", false, true, LocalTime.of(11, 0), null, false, null, List.of(), List.of(), List.of());
        assertThat(PolicyEvaluator.notifyNow(noEnd, SENDER, NOON)).isTrue();
        var noStart = policy(BasePolicy.EVERYONE, BasePolicy.EVERYONE, "ALLOW", false, true, null, LocalTime.of(13, 0), false, null, List.of(), List.of(), List.of());
        assertThat(PolicyEvaluator.notifyNow(noStart, SENDER, NOON)).isTrue();
        // bypass: only an ALLOW rule of THIS sender with bypassQuietHours
        assertThat(PolicyEvaluator.notifyNow(withRules(dnd, new PolicySnapshot.PersonRule(SENDER, Channel.MESSAGE, true, false, true)), SENDER, NOON)).isTrue();
        assertThat(PolicyEvaluator.notifyNow(withRules(dnd, new PolicySnapshot.PersonRule(OTHER, Channel.MESSAGE, true, false, true)), SENDER, NOON)).isFalse();
        assertThat(PolicyEvaluator.notifyNow(withRules(dnd, new PolicySnapshot.PersonRule(SENDER, Channel.MESSAGE, false, false, true)), SENDER, NOON)).isFalse();
        assertThat(PolicyEvaluator.notifyNow(withRules(dnd, new PolicySnapshot.PersonRule(SENDER, Channel.MESSAGE, true, true, false)), SENDER, NOON)).isFalse();
    }

    // ---- window helpers ----

    @Test
    void inWindow_edgeCases() {
        assertThat(PolicyEvaluator.inWindow(LocalTime.of(3, 0), LocalTime.of(9, 0), LocalTime.of(9, 0))).as("start==end is whole day").isTrue();
        assertThat(PolicyEvaluator.inWindow(LocalTime.of(9, 0), LocalTime.of(9, 0), LocalTime.of(17, 0))).as("start inclusive").isTrue();
        assertThat(PolicyEvaluator.inWindow(LocalTime.of(17, 0), LocalTime.of(9, 0), LocalTime.of(17, 0))).as("end exclusive").isFalse();
        assertThat(PolicyEvaluator.inWindow(LocalTime.of(23, 30), LocalTime.of(22, 0), LocalTime.of(6, 0))).isTrue();
        assertThat(PolicyEvaluator.inWindow(LocalTime.of(5, 59), LocalTime.of(22, 0), LocalTime.of(6, 0))).isTrue();
        assertThat(PolicyEvaluator.inWindow(LocalTime.of(6, 0), LocalTime.of(22, 0), LocalTime.of(6, 0))).isFalse();
        assertThat(PolicyEvaluator.inWindow(LocalTime.of(12, 0), LocalTime.of(22, 0), LocalTime.of(6, 0))).isFalse();
    }
}
