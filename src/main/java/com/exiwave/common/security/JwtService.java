package com.exiwave.common.security;

import com.exiwave.common.config.ExiWaveProperties;
import io.jsonwebtoken.Claims;
import io.jsonwebtoken.JwtException;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import org.springframework.stereotype.Component;

import javax.crypto.SecretKey;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.util.Date;
import java.util.Optional;
import java.util.UUID;

/** Access tokens: short-lived HS256 JWTs carrying user, session and device ids. */
@Component
public class JwtService {
    private final SecretKey key;
    private final String issuer;
    private final java.time.Duration ttl;
    private final Clock clock;

    public JwtService(ExiWaveProperties props, Clock clock) {
        this.key = Keys.hmacShaKeyFor(props.security().jwtSecret().getBytes(StandardCharsets.UTF_8));
        this.issuer = props.security().jwtIssuer();
        this.ttl = props.security().accessTokenTtl();
        this.clock = clock;
    }

    public IssuedToken issue(AuthenticatedUser user) {
        Instant now = clock.instant();
        Instant exp = now.plus(ttl);
        String token = Jwts.builder()
                .issuer(issuer)
                .subject(user.userId().toString())
                .id(UUID.randomUUID().toString())
                .claim("sid", user.sessionId().toString())
                .claim("did", user.deviceId().toString())
                .issuedAt(Date.from(now))
                .expiration(Date.from(exp))
                .signWith(key)
                .compact();
        return new IssuedToken(token, exp);
    }

    /** Parses and verifies signature, issuer and expiry. Empty when invalid. */
    public Optional<AuthenticatedUser> parse(String token) {
        try {
            Claims c = Jwts.parser().verifyWith(key).requireIssuer(issuer)
                    .clock(() -> Date.from(clock.instant()))
                    .build().parseSignedClaims(token).getPayload();
            return Optional.of(new AuthenticatedUser(
                    UUID.fromString(c.getSubject()),
                    UUID.fromString(c.get("did", String.class)),
                    UUID.fromString(c.get("sid", String.class))));
        } catch (JwtException | IllegalArgumentException | NullPointerException e) {
            return Optional.empty();
        }
    }

    public record IssuedToken(String token, Instant expiresAt) {}
}
