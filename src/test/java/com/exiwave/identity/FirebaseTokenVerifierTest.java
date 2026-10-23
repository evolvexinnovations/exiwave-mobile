package com.exiwave.identity;

import com.exiwave.common.config.ExiWaveProperties;
import com.exiwave.common.error.ApiException;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.jsonwebtoken.Jwts;
import org.junit.jupiter.api.Test;

import java.security.KeyPair;
import java.time.Clock;
import java.util.Date;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class FirebaseTokenVerifierTest {
    private static ExiWaveProperties props(String project) {
        ExiWaveProperties p = mock(ExiWaveProperties.class);
        ExiWaveProperties.Auth auth = new ExiWaveProperties.Auth(null, 10,
                new ExiWaveProperties.Auth.Firebase(project, "https://example.invalid/certs"), new ExiWaveProperties.Auth.SingleDevice(true));
        when(p.auth()).thenReturn(auth);
        return p;
    }

    @Test
    void disabledWhenNoProjectConfigured() {
        FirebaseTokenVerifier v = new FirebaseTokenVerifier(props(""), new ObjectMapper(), Clock.systemUTC());
        assertThat(v.enabled()).isFalse();
        assertThatThrownBy(() -> v.verify("x.y.z")).isInstanceOf(ApiException.class);
    }

    @Test
    void rejectsTokensSignedByAnUnknownKey() {
        // Looks like a Firebase token (right issuer/audience/provider) but signed by a key Google never published.
        KeyPair kp = Jwts.SIG.RS256.keyPair().build();
        String token = Jwts.builder().header().keyId("not-a-google-kid").and()
                .issuer("https://securetoken.google.com/exiwave").audience().add("exiwave").and()
                .subject("uid-1").claim("phone_number", "+919876543210").claim("firebase", Map.of("sign_in_provider", "phone"))
                .expiration(new Date(System.currentTimeMillis() + 60_000)).signWith(kp.getPrivate()).compact();
        FirebaseTokenVerifier v = new FirebaseTokenVerifier(props("exiwave"), new ObjectMapper(), Clock.systemUTC());
        assertThatThrownBy(() -> v.verify(token)).isInstanceOf(ApiException.class).hasMessageContaining("verification failed");
    }

    @Test
    void rejectsGarbage() {
        FirebaseTokenVerifier v = new FirebaseTokenVerifier(props("exiwave"), new ObjectMapper(), Clock.systemUTC());
        assertThatThrownBy(() -> v.verify("")).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> v.verify("abc")).isInstanceOf(ApiException.class);
    }
}
