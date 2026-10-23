package com.exiwave.privacy;

import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.ZoneId;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** Per-chat restrictions: "you may call me, but voice only" / "video only 18:00–21:00" / "text only 9–17". */
class PolicyEvaluatorVideoCallTest {
    private static final UUID ME = UUID.randomUUID();
    private static final UUID SENDER = UUID.randomUUID();
    private static final PolicyEvaluator.Relationship CONTACT = new PolicyEvaluator.Relationship(true, false, false);
    private static final String ZONE = "Asia/Kolkata";

    private static PolicySnapshot with(List<PolicySnapshot.PersonRule> rules) {
        return new PolicySnapshot(ME, 3, BasePolicy.EVERYONE, BasePolicy.EVERYONE, "ALLOW", false, false,
                false, null, null, false, null, ZONE, true, rules, List.of(), List.of());
    }
    private static Instant at(String isoLocal) { return LocalDateTime.parse(isoLocal).atZone(ZoneId.of(ZONE)).toInstant(); }

    @Test
    void videoCallIsAllowedWhenPlainCallIsAllowedAndNoVideoRule() {
        Decision d = PolicyEvaluator.evaluate(with(List.of()), SENDER, CONTACT, Channel.VIDEO_CALL, at("2026-10-23T12:00"));
        assertThat(d.authorized()).isTrue();
    }

    @Test
    void voiceOnly_denyRuleOnVideoBlocksVideoButNotVoice() {
        var p = with(List.of(new PolicySnapshot.PersonRule(SENDER, Channel.VIDEO_CALL, false, false, false, null, null)));
        assertThat(PolicyEvaluator.evaluate(p, SENDER, CONTACT, Channel.VIDEO_CALL, at("2026-10-23T12:00")).reason()).isEqualTo(Decision.Reason.PERSON_DENIED);
        assertThat(PolicyEvaluator.evaluate(p, SENDER, CONTACT, Channel.CALL, at("2026-10-23T12:00")).authorized()).isTrue();
    }

    @Test
    void videoWindowRestrictsVideoOnly() {
        var p = with(List.of(new PolicySnapshot.PersonRule(SENDER, Channel.VIDEO_CALL, true, false, false, LocalTime.of(18, 0), LocalTime.of(21, 0))));
        assertThat(PolicyEvaluator.evaluate(p, SENDER, CONTACT, Channel.VIDEO_CALL, at("2026-10-23T19:30")).authorized()).isTrue();
        assertThat(PolicyEvaluator.evaluate(p, SENDER, CONTACT, Channel.VIDEO_CALL, at("2026-10-23T10:00")).reason()).isEqualTo(Decision.Reason.PERSON_OUTSIDE_WINDOW);
        assertThat(PolicyEvaluator.evaluate(p, SENDER, CONTACT, Channel.CALL, at("2026-10-23T10:00")).authorized()).isTrue();
    }

    @Test
    void callDenyAlsoDeniesVideo() {
        var p = with(List.of(new PolicySnapshot.PersonRule(SENDER, Channel.CALL, false, false, false, null, null)));
        assertThat(PolicyEvaluator.evaluate(p, SENDER, CONTACT, Channel.VIDEO_CALL, at("2026-10-23T12:00")).reason()).isEqualTo(Decision.Reason.PERSON_DENIED);
    }

    @Test
    void textOnlyBetweenNineAndFive() {
        var p = with(List.of(new PolicySnapshot.PersonRule(SENDER, Channel.MESSAGE, true, false, false, LocalTime.of(9, 0), LocalTime.of(17, 0))));
        assertThat(PolicyEvaluator.evaluate(p, SENDER, CONTACT, Channel.MESSAGE, at("2026-10-23T11:00")).authorized()).isTrue();
        assertThat(PolicyEvaluator.evaluate(p, SENDER, CONTACT, Channel.MESSAGE, at("2026-10-23T22:00")).reason()).isEqualTo(Decision.Reason.PERSON_OUTSIDE_WINDOW);
    }
}
