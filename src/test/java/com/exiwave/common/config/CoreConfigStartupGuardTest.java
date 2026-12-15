package com.exiwave.common.config;

import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;

import java.time.Duration;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * M-06 regression test. A fixed OTP dev-code must never be reachable for every phone number on prod,
 * whether that happens by leaving EXIWAVE_OTP_TEST_NUMBERS unset (already refused before this change)
 * or by setting it to the literal wildcard "*" (previously only logged a warning and let the app start).
 */
class CoreConfigStartupGuardTest {
    private static final String SECRET = "0123456789abcdef0123456789abcdef0123456789";
    private final CoreConfig config = new CoreConfig();

    private ExiWaveProperties props(String devCode, List<String> testNumbers) {
        return new ExiWaveProperties(
                new ExiWaveProperties.Security(SECRET, "exiwave", Duration.ofMinutes(15), Duration.ofDays(30), "pepper-pepper-pepper", List.of(), ""),
                new ExiWaveProperties.Auth(new ExiWaveProperties.Auth.Otp(6, Duration.ofMinutes(10), 5, Duration.ofSeconds(30), devCode, testNumbers),
                        10, new ExiWaveProperties.Auth.Firebase(null, null), new ExiWaveProperties.Auth.SingleDevice(false)),
                new ExiWaveProperties.Sms("log-metadata", null, null, null, null),
                null, null, null, null, null, null, null, null, null, null);
    }

    private static MockEnvironment prodEnv() {
        MockEnvironment env = new MockEnvironment();
        env.setActiveProfiles("prod");
        return env;
    }

    @Test
    void refusesToStart_devCodeSet_noTestNumbers() {
        assertThatThrownBy(() -> config.startupGuard(props("123456", List.of()), prodEnv()))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("EXIWAVE_OTP_TEST_NUMBERS");
    }

    @Test
    void refusesToStart_devCodeSet_wildcardTestNumbers() {
        // This is the M-06 gap: "*" used to pass with only a log warning, opening the dev code to every
        // real phone number in production exactly as if no allowlist were set at all.
        assertThatThrownBy(() -> config.startupGuard(props("123456", List.of("*")), prodEnv()))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("*");
    }

    @Test
    void startsFine_devCodeSet_explicitAllowlist() {
        assertThat(config.startupGuard(props("123456", List.of("+919876543210")), prodEnv())).isNotNull();
    }

    @Test
    void startsFine_devCodeNotSet() {
        assertThat(config.startupGuard(props("", List.of()), prodEnv())).isNotNull();
        assertThat(config.startupGuard(props(null, null), prodEnv())).isNotNull();
    }
}
