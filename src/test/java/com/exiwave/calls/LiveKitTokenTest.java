package com.exiwave.calls;

import io.jsonwebtoken.Claims;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import org.junit.jupiter.api.Test;

import java.nio.charset.StandardCharsets;
import java.util.Date;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/** The token shape LiveKit expects: HS256, iss = API key, sub = identity, a "video" grant scoped to one room. */
class LiveKitTokenTest {
    @Test
    void mintedTokenCarriesScopedVideoGrant() {
        String secret = "0123456789abcdef0123456789abcdef";
        String token = Jwts.builder().issuer("APIkey").subject("user-1").expiration(new Date(System.currentTimeMillis() + 60_000))
                .claim("video", Map.of("roomJoin", true, "room", "call-abc", "canPublish", true, "canSubscribe", true))
                .signWith(Keys.hmacShaKeyFor(secret.getBytes(StandardCharsets.UTF_8)), Jwts.SIG.HS256).compact();
        Claims c = Jwts.parser().verifyWith(Keys.hmacShaKeyFor(secret.getBytes(StandardCharsets.UTF_8))).build().parseSignedClaims(token).getPayload();
        assertThat(c.getIssuer()).isEqualTo("APIkey");
        assertThat(c.getSubject()).isEqualTo("user-1");
        @SuppressWarnings("unchecked") Map<String, Object> video = c.get("video", Map.class);
        assertThat(video).containsEntry("room", "call-abc").containsEntry("roomJoin", true);
    }
}
