package com.exiwave.trace;

import com.exiwave.common.error.ApiException;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class TraceUnitTest {
    @Test
    void signInKindFromThePath() {
        assertThat(LoginEventRecorder.methodOf("/api/v1/auth/otp/verify")).isEqualTo("OTP");
        assertThat(LoginEventRecorder.methodOf("/api/v1/auth/firebase/verify")).isEqualTo("FIREBASE");
        assertThat(LoginEventRecorder.methodOf("/api/v1/auth/password/login")).isEqualTo("PASSWORD");
        assertThat(LoginEventRecorder.methodOf("/api/v1/auth/two-step/verify")).isEqualTo("TWO_STEP");
        assertThat(LoginEventRecorder.methodOf("/api/v1/auth/passkeys/login")).isEqualTo("PASSKEY");
        assertThat(LoginEventRecorder.methodOf("/api/v1/auth/refresh")).isNull();
    }

    @Test
    void headersAreCleanedAndCut() {
        assertThat(LoginEventRecorder.cut(" Hyder\u0000abad ", 80)).isEqualTo("Hyderabad");
        assertThat(LoginEventRecorder.cut("x".repeat(300), 200)).hasSize(200);
        assertThat(LoginEventRecorder.cut("   ", 10)).isNull();
    }

    @Test
    void everyAdminLookNeedsAReason() {
        assertThatThrownBy(() -> TraceService.reason(null)).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> TraceService.reason("because")).isInstanceOf(ApiException.class);
        assertThat(TraceService.reason("  Police request FIR 12/2026 ")).isEqualTo("Police request FIR 12/2026");
        assertThat(TraceService.reason("r".repeat(500))).hasSize(300);
    }
}
