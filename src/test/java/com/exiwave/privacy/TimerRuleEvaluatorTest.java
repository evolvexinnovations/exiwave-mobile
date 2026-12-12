package com.exiwave.privacy;

import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * 12 Dec (owner): Timer Rules - a [start, end) period during which ONE-TO-ONE calls / messages to the user are held
 * off. Group features never see it; it expires exactly at the end (no job); time zones don't move it.
 */
class TimerRuleEvaluatorTest {
    private static final UUID ME = UUID.randomUUID();
    private static final UUID SENDER = UUID.randomUUID();
    private static final PolicyEvaluator.Relationship CONTACT = new PolicyEvaluator.Relationship(true, false, false);
    private static final Instant T0 = Instant.parse("2026-12-12T10:00:00Z");
    private static final Instant T1 = T0.plus(Duration.ofHours(2));

    private static PolicySnapshot snap(String tz, List<PolicySnapshot.PersonRule> rules, List<PolicySnapshot.TemporaryOverride> overrides,
                                       PolicySnapshot.TimerRule... timers) {
        return new PolicySnapshot(ME, 3, BasePolicy.EVERYONE, BasePolicy.EVERYONE, "ALLOW", false, false, false, null, null,
                false, null, tz, true, rules, List.of(), overrides, List.of(timers));
    }
    private static PolicySnapshot msgTimer() { return snap("Asia/Kolkata", List.of(), List.of(), new PolicySnapshot.TimerRule(Channel.MESSAGE, T0, T1)); }
    private static Decision eval(PolicySnapshot p, Channel c, Instant now) { return PolicyEvaluator.evaluate(p, SENDER, CONTACT, c, now); }

    @Test
    void activeOnlyInsideThePeriod_expiresExactlyAtTheEnd() {
        PolicySnapshot p = msgTimer();
        assertThat(eval(p, Channel.MESSAGE, T0.minusSeconds(1)).authorized()).as("scheduled: not yet").isTrue();
        assertThat(eval(p, Channel.MESSAGE, T0).reason()).as("active from the start").isEqualTo(Decision.Reason.TIMER_RULE);
        assertThat(eval(p, Channel.MESSAGE, T1.minusSeconds(1)).authorized()).isFalse();
        assertThat(eval(p, Channel.MESSAGE, T1).authorized()).as("expired at the end - restores normal messaging").isTrue();
        assertThat(eval(p, Channel.MESSAGE, T1.plus(Duration.ofDays(30))).authorized()).as("and stays expired").isTrue();
        assertThat(new PolicySnapshot.TimerRule(Channel.MESSAGE, T0, T1).status(T0.minusSeconds(1))).isEqualTo("SCHEDULED");
        assertThat(new PolicySnapshot.TimerRule(Channel.MESSAGE, T0, T1).status(T0)).isEqualTo("ACTIVE");
        assertThat(new PolicySnapshot.TimerRule(Channel.MESSAGE, T0, T1).status(T1)).isEqualTo("EXPIRED");
    }

    @Test
    void groupFeaturesAreNeverAffected() {
        Instant mid = T0.plus(Duration.ofHours(1));
        assertThat(PolicyEvaluator.evaluate(msgTimer(), SENDER, CONTACT, Channel.MESSAGE, mid, false).authorized()).isTrue();
        PolicySnapshot calls = snap("UTC", List.of(), List.of(), new PolicySnapshot.TimerRule(Channel.CALL, T0, T1));
        assertThat(PolicyEvaluator.evaluate(calls, SENDER, CONTACT, Channel.CALL, mid, false).authorized()).isTrue();
        assertThat(PolicyEvaluator.evaluate(calls, SENDER, CONTACT, Channel.VIDEO_CALL, mid, false).authorized()).isTrue();
    }

    @Test
    void channelsAreSeparate_videoFollowsCalls() {
        Instant mid = T0.plus(Duration.ofHours(1));
        assertThat(eval(msgTimer(), Channel.CALL, mid).authorized()).as("a message rule leaves calls alone").isTrue();
        PolicySnapshot calls = snap("UTC", List.of(), List.of(), new PolicySnapshot.TimerRule(Channel.CALL, T0, T1));
        assertThat(eval(calls, Channel.CALL, mid).reason()).isEqualTo(Decision.Reason.TIMER_RULE);
        assertThat(eval(calls, Channel.VIDEO_CALL, mid).reason()).isEqualTo(Decision.Reason.TIMER_RULE);
        assertThat(eval(calls, Channel.MESSAGE, mid).authorized()).isTrue();
    }

    @Test
    void timeZoneDoesNotMoveIt() {
        Instant mid = T0.plus(Duration.ofHours(1));
        for (String tz : List.of("Asia/Kolkata", "America/Los_Angeles", "Pacific/Kiritimati", "UTC", "Not/AZone")) {
            PolicySnapshot p = snap(tz, List.of(), List.of(), new PolicySnapshot.TimerRule(Channel.MESSAGE, T0, T1));
            assertThat(eval(p, Channel.MESSAGE, mid).authorized()).as(tz).isFalse();
            assertThat(eval(p, Channel.MESSAGE, T1).authorized()).as(tz).isTrue();
        }
    }

    @Test
    void exceptionsAndBlocksKeepTheirMeaning() {
        Instant mid = T0.plus(Duration.ofHours(1));
        var vip = new PolicySnapshot.PersonRule(SENDER, Channel.MESSAGE, true, true, false);
        assertThat(eval(snap("UTC", List.of(vip), List.of(), new PolicySnapshot.TimerRule(Channel.MESSAGE, T0, T1)), Channel.MESSAGE, mid).authorized())
                .as("a person allowed to bypass schedules still gets through").isTrue();
        var open = new PolicySnapshot.TemporaryOverride(UUID.randomUUID(), Channel.MESSAGE, "OPEN", T1.plusSeconds(60));
        assertThat(eval(snap("UTC", List.of(), List.of(open), new PolicySnapshot.TimerRule(Channel.MESSAGE, T0, T1)), Channel.MESSAGE, mid).authorized()).isTrue();
        var blocked = new PolicyEvaluator.Relationship(true, true, false);
        assertThat(PolicyEvaluator.evaluate(msgTimer(), SENDER, blocked, Channel.MESSAGE, T1.plusSeconds(1)).reason())
                .as("expiry never lifts a block").isEqualTo(Decision.Reason.BLOCKED_BY_RECIPIENT);
    }

    @Test
    void oldCachedSnapshotsWithoutTheFieldAreSafe_andNoRuleMeansNothing() {
        PolicySnapshot legacy = new PolicySnapshot(ME, 1, BasePolicy.EVERYONE, BasePolicy.EVERYONE, "ALLOW", false, false, false, null, null,
                false, null, "UTC", true, List.of(), List.of(), List.of(), null);
        assertThat(eval(legacy, Channel.MESSAGE, T0).authorized()).isTrue();
        assertThat(eval(PolicySnapshot.defaults(ME), Channel.MESSAGE, T0).authorized()).isTrue();
        assertThat(MessageDenial.publicReason(Decision.Reason.TIMER_RULE)).isEqualTo(MessageDenial.NOT_NOW);
    }
}
