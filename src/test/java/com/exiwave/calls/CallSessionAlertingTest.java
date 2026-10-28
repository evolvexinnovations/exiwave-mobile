package com.exiwave.calls;

import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

class CallSessionAlertingTest {
    private final UUID caller = UUID.randomUUID(), callee = UUID.randomUUID();
    private final Instant t0 = Instant.parse("2026-10-28T10:00:00Z");

    @Test
    void alertsOnceWhileRinging() {
        CallSession c = new CallSession(caller, callee, UUID.randomUUID(), "AUDIO", t0);
        assertThat(c.markAlerted(t0.plusSeconds(1))).isTrue();
        assertThat(c.markAlerted(t0.plusSeconds(2))).isFalse();
        assertThat(c.getAlertedAt()).isEqualTo(t0.plusSeconds(1));
    }

    @Test
    void noAlertAfterAnswerOrEnd() {
        CallSession answered = new CallSession(caller, callee, UUID.randomUUID(), "AUDIO", t0);
        answered.accept(UUID.randomUUID(), t0);
        assertThat(answered.markAlerted(t0)).isFalse();
        CallSession ended = new CallSession(caller, callee, UUID.randomUUID(), "AUDIO", t0);
        ended.end("CANCELLED", t0);
        assertThat(ended.markAlerted(t0)).isFalse();
    }

    @Test
    void captionConsentIsPerSpeaker_andOffByDefault() {
        CallSession c = new CallSession(caller, callee, UUID.randomUUID(), "AUDIO", t0);
        assertThat(c.captionsConsentOf(caller)).isFalse();
        assertThat(c.captionsConsentOf(callee)).isFalse();
        c.setCaptionsConsent(callee, true);
        assertThat(c.captionsConsentOf(callee)).isTrue();
        assertThat(c.captionsConsentOf(caller)).isFalse();
        UUID stranger = UUID.randomUUID();
        c.setCaptionsConsent(stranger, true);
        assertThat(c.captionsConsentOf(stranger)).isFalse();
    }
}
