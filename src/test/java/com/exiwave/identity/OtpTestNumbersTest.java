package com.exiwave.identity;

import org.junit.jupiter.api.Test;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/** The allowlist rule behind the fixed pre-launch OTP code (see AuthService.requestOtp). */
class OtpTestNumbersTest {
    private static boolean allowed(List<String> testNumbers, String phone) {
        return testNumbers == null || testNumbers.isEmpty() || testNumbers.contains("*") || testNumbers.contains(phone);
    }

    @Test
    void listedNumberAllowedOthersNot() {
        List<String> list = List.of("+919000000000");
        assertThat(allowed(list, "+919000000000")).isTrue();
        assertThat(allowed(list, "+916302533237")).isFalse();
    }

    @Test
    void wildcardOpensEveryNumber() {
        assertThat(allowed(List.of("*"), "+916302533237")).isTrue();
        assertThat(allowed(List.of("+919000000000", "*"), "+911111111111")).isTrue();
    }

    @Test
    void emptyListMeansLocalDevOnlyBehaviour() {
        assertThat(allowed(List.of(), "+911111111111")).isTrue();
        assertThat(allowed(null, "+911111111111")).isTrue();
    }
}
