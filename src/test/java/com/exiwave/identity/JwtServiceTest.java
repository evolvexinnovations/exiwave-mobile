package com.exiwave.identity;

import com.exiwave.common.config.ExiWaveProperties;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.common.security.JwtService;
import org.junit.jupiter.api.Test;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

class JwtServiceTest {
    private static ExiWaveProperties props(String secret) {
        return new ExiWaveProperties(
                new ExiWaveProperties.Security(secret, "exiwave", Duration.ofMinutes(15), Duration.ofDays(30), "pepper-pepper-pepper", List.of(), ""),
                null, null, null, null, null, null, null, null, null, null, null, null);
    }

    @Test
    void roundTripAndExpiry() {
        Instant t0 = Instant.parse("2026-10-14T10:00:00Z");
        var clock = new MutableClock(t0);
        JwtService jwt = new JwtService(props("0123456789abcdef0123456789abcdef0123456789"), clock);
        AuthenticatedUser u = new AuthenticatedUser(UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID());
        var issued = jwt.issue(u);
        assertThat(jwt.parse(issued.token())).contains(u);
        clock.now = t0.plus(Duration.ofMinutes(16));
        assertThat(jwt.parse(issued.token())).isEmpty();
    }

    @Test
    void rejectsTamperingAndWrongKey() {
        JwtService a = new JwtService(props("0123456789abcdef0123456789abcdef0123456789"), Clock.systemUTC());
        JwtService b = new JwtService(props("ffffffffffffffffffffffffffffffffffffffffff"), Clock.systemUTC());
        String token = a.issue(new AuthenticatedUser(UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID())).token();
        assertThat(b.parse(token)).isEmpty();
        // Change one character in the middle of the signature (the old "replace the last two with xx" passed by
        // chance when the token already ended in characters that decode to the same bits — a flaky test).
        int i = token.lastIndexOf('.') + 10;
        char c = token.charAt(i);
        String tampered = token.substring(0, i) + (c == 'A' ? 'B' : 'A') + token.substring(i + 1);
        assertThat(a.parse(tampered)).isEmpty();
        assertThat(a.parse("not.a.jwt")).isEmpty();
    }

    static final class MutableClock extends Clock {
        Instant now;
        MutableClock(Instant now) { this.now = now; }
        @Override public ZoneOffset getZone() { return ZoneOffset.UTC; }
        @Override public Clock withZone(java.time.ZoneId zone) { return this; }
        @Override public Instant instant() { return now; }
    }
}
