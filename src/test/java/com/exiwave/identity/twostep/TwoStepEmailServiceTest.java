package com.exiwave.identity.twostep;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class TwoStepEmailServiceTest {
    @Test
    void normalizesAndRejectsAddresses() {
        assertThat(TwoStepEmailService.normalize("  Balu.K@Example.COM ")).isEqualTo("balu.k@example.com");
        assertThat(TwoStepEmailService.normalize("a+tag@mail.co.in")).isEqualTo("a+tag@mail.co.in");
        assertThat(TwoStepEmailService.normalize("no-at-sign")).isNull();
        assertThat(TwoStepEmailService.normalize("a@b")).isNull();
        assertThat(TwoStepEmailService.normalize("a b@c.com")).isNull();
        assertThat(TwoStepEmailService.normalize(null)).isNull();
        assertThat(TwoStepEmailService.normalize("x".repeat(250) + "@a.com")).isNull();
    }

    @Test
    void masksEnoughToRecognise() {
        assertThat(TwoStepEmailService.mask("balu.k@gmail.com")).isEqualTo("ba•••@gmail.com");
        assertThat(TwoStepEmailService.mask("ab@x.org")).isEqualTo("a•••@x.org");
        assertThat(TwoStepEmailService.mask("a@x.org")).isEqualTo("a•••@x.org");
        assertThat(TwoStepEmailService.mask("broken")).isEqualTo("•••");
        assertThat(TwoStepEmailService.mask(null)).isNull();
    }

    @Test
    void purposesFitTheOtpChallengeColumn() { // otp_challenge.purpose is VARCHAR(16)
        for (String p : new String[] { TwoStepEmailService.PURPOSE_EMAIL_VERIFY, TwoStepEmailService.PURPOSE_RESET, TwoStepEmailService.PURPOSE_EMAIL_SIGN_IN })
            assertThat(p.length()).isLessThanOrEqualTo(16);
    }
}
