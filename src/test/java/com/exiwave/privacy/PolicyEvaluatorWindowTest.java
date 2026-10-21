package com.exiwave.privacy;

import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.ZoneId;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** Per-person time windows (spec §16/§17): "only let X reach me between these hours". */
class PolicyEvaluatorWindowTest {
    private static final UUID ME = UUID.randomUUID();
    private static final UUID SENDER = UUID.randomUUID();
    private static final PolicyEvaluator.Relationship STRANGER = new PolicyEvaluator.Relationship(false, false, false);
    private static final PolicyEvaluator.Relationship CONTACT = new PolicyEvaluator.Relationship(true, false, false);
    private static final String ZONE = "Asia/Kolkata";

    private static PolicySnapshot withRule(BasePolicy msgBase, PolicySnapshot.PersonRule rule) {
        return new PolicySnapshot(ME, 7, BasePolicy.EVERYONE, msgBase, "ALLOW", false, false,
                false, null, null, false, null, ZONE, true, rule == null ? List.of() : List.of(rule), List.of(), List.of());
    }

    private static PolicySnapshot.PersonRule allowWindow(LocalTime start, LocalTime end) {
        return new PolicySnapshot.PersonRule(SENDER, Channel.MESSAGE, true, false, false, start, end);
    }

    private static Instant at(String isoLocal, String zone) {
        return LocalDateTime.parse(isoLocal).atZone(ZoneId.of(zone)).toInstant();
    }

    private static Decision eval(PolicySnapshot p, PolicyEvaluator.Relationship rel, String isoLocal) {
        return PolicyEvaluator.evaluate(p, SENDER, rel, Channel.MESSAGE, at(isoLocal, ZONE));
    }

    @Test
    void allowedInsideTheWindow() {
        var p = withRule(BasePolicy.SELECTED_PEOPLE_ONLY, allowWindow(LocalTime.of(18, 0), LocalTime.of(21, 0)));
        Decision d = eval(p, STRANGER, "2026-10-21T19:00");
        assertThat(d.authorized()).isTrue();
        assertThat(d.reason()).isEqualTo(Decision.Reason.ALLOWED);
    }

    @Test
    void deniedOutsideTheWindow() {
        var p = withRule(BasePolicy.SELECTED_PEOPLE_ONLY, allowWindow(LocalTime.of(18, 0), LocalTime.of(21, 0)));
        Decision d = eval(p, STRANGER, "2026-10-21T22:00");
        assertThat(d.authorized()).isFalse();
        assertThat(d.reason()).isEqualTo(Decision.Reason.PERSON_OUTSIDE_WINDOW);
    }

    @Test
    void windowRestrictsEvenWhenBaseWouldAllow() {
        // messageBase = EVERYONE and the sender is a contact, yet the window still boxes them in.
        var p = withRule(BasePolicy.EVERYONE, allowWindow(LocalTime.of(18, 0), LocalTime.of(21, 0)));
        assertThat(eval(p, CONTACT, "2026-10-21T10:00").reason()).isEqualTo(Decision.Reason.PERSON_OUTSIDE_WINDOW);
        assertThat(eval(p, CONTACT, "2026-10-21T19:30").authorized()).isTrue();
    }

    @Test
    void overnightWindowWrapsPastMidnight() {
        var p = withRule(BasePolicy.SELECTED_PEOPLE_ONLY, allowWindow(LocalTime.of(22, 0), LocalTime.of(6, 0)));
        assertThat(eval(p, STRANGER, "2026-10-21T23:30").authorized()).isTrue();   // late night
        assertThat(eval(p, STRANGER, "2026-10-22T05:00").authorized()).isTrue();   // early morning
        assertThat(eval(p, STRANGER, "2026-10-21T12:00").reason()).isEqualTo(Decision.Reason.PERSON_OUTSIDE_WINDOW);
    }

    @Test
    void noWindowAllowsAtAnyTime() {
        var p = withRule(BasePolicy.SELECTED_PEOPLE_ONLY, new PolicySnapshot.PersonRule(SENDER, Channel.MESSAGE, true, false, false));
        assertThat(eval(p, STRANGER, "2026-10-21T03:00").authorized()).isTrue();
        assertThat(eval(p, STRANGER, "2026-10-21T15:00").authorized()).isTrue();
    }

    @Test
    void windowIsIgnoredForADenyRule() {
        var deny = new PolicySnapshot.PersonRule(SENDER, Channel.MESSAGE, false, false, false, LocalTime.of(18, 0), LocalTime.of(21, 0));
        var p = withRule(BasePolicy.EVERYONE, deny);
        assertThat(eval(p, CONTACT, "2026-10-21T19:00").reason()).isEqualTo(Decision.Reason.PERSON_DENIED);
    }

    @Test
    void windowIsEvaluatedInTheUsersTimezone() {
        var p = withRule(BasePolicy.SELECTED_PEOPLE_ONLY, allowWindow(LocalTime.of(18, 0), LocalTime.of(21, 0)));
        // 19:00 IST is inside; the same wall-clock 19:00 UTC is 00:30 IST next day — outside.
        assertThat(PolicyEvaluator.evaluate(p, SENDER, STRANGER, Channel.MESSAGE, at("2026-10-21T19:00", "Asia/Kolkata")).authorized()).isTrue();
        assertThat(PolicyEvaluator.evaluate(p, SENDER, STRANGER, Channel.MESSAGE, at("2026-10-21T19:00", "UTC")).reason())
                .isEqualTo(Decision.Reason.PERSON_OUTSIDE_WINDOW);
    }
}
