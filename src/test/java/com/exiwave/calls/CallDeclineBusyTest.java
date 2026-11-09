package com.exiwave.calls;

import com.exiwave.calls.dto.CallDtos.DeclineRequest;
import jakarta.validation.Validation;
import jakarta.validation.Validator;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/** A callee on a normal phone call declines with reason BUSY, so the caller sees "On another call". */
class CallDeclineBusyTest {
    private final Validator validator = Validation.buildDefaultValidatorFactory().getValidator();

    @Test
    void busyDeclineEndsAsBusy_plainDeclineStaysDeclined() {
        assertThat(CallService.declineReason(true)).isEqualTo("BUSY");
        assertThat(CallService.declineReason(false)).isEqualTo("DECLINED");
    }

    @Test
    void busyTokenFromThePushOnlyMatchesItsOwnCallAndCallee() {
        java.util.UUID call = java.util.UUID.randomUUID(), callee = java.util.UUID.randomUUID(), other = java.util.UUID.randomUUID();
        String t = CallService.busyToken("pepper", call, callee);
        assertThat(CallService.busyTokenMatches("pepper", call, callee, t)).isTrue();
        assertThat(CallService.busyTokenMatches("pepper", other, callee, t)).isFalse();   // another call
        assertThat(CallService.busyTokenMatches("pepper", call, other, t)).isFalse();     // another person
        assertThat(CallService.busyTokenMatches("other-pepper", call, callee, t)).isFalse();
        assertThat(CallService.busyTokenMatches("pepper", call, callee, "")).isFalse();
        assertThat(CallService.busyTokenMatches("pepper", call, callee, null)).isFalse();
    }

    @Test
    void ringTokenOnlyMatchesItsOwnCall_andTheBusyTokenAlsoProvesRinging() {
        java.util.UUID call = java.util.UUID.randomUUID(), callee = java.util.UUID.randomUUID();
        String ring = CallService.ringToken("pepper", call, callee);
        assertThat(ring).isNotEqualTo(CallService.busyToken("pepper", call, callee)); // a ring token can't end a call as busy
        assertThat(CallService.ringTokenMatches("pepper", call, callee, ring)).isTrue();
        assertThat(CallService.ringTokenMatches("pepper", call, callee, CallService.busyToken("pepper", call, callee))).isTrue();
        assertThat(CallService.busyTokenMatches("pepper", call, callee, ring)).isFalse();
        assertThat(CallService.ringTokenMatches("pepper", java.util.UUID.randomUUID(), callee, ring)).isFalse();
        assertThat(CallService.ringTokenMatches("pepper", call, callee, "")).isFalse();
    }

    @Test
    void onlyBusyIsAcceptedAsAReason() {
        assertThat(validator.validate(new DeclineRequest("BUSY"))).isEmpty();
        assertThat(validator.validate(new DeclineRequest(null))).isEmpty();
        assertThat(validator.validate(new DeclineRequest("COMPLETED"))).isNotEmpty();
    }
}
