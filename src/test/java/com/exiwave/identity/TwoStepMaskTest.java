package com.exiwave.identity;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/** 21 Dec (tester row 22): the Forgot-PIN screen shows the registered number masked. */
class TwoStepMaskTest {
    @Test
    void keepsCountryStartAndLastFour() {
        assertThat(AuthService.maskNumber("+919876543210")).isEqualTo("+91••••••3210");
        assertThat(AuthService.maskNumber("+14155550123")).isEqualTo("+14•••••0123");
    }

    @Test
    void shortOrMissing() {
        assertThat(AuthService.maskNumber(null)).isEqualTo("••••");
        assertThat(AuthService.maskNumber("+1234")).isEqualTo("••••");
    }
}
