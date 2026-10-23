package com.exiwave.identity;

import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import com.exiwave.common.config.ExiWaveProperties;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.jsonwebtoken.Claims;
import io.jsonwebtoken.Jws;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.Locator;
import io.jsonwebtoken.ProtectedHeader;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.security.Key;
import java.security.cert.CertificateFactory;
import java.security.cert.X509Certificate;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Date;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Verifies Firebase Authentication ID tokens without the Firebase Admin SDK: Google publishes the
 * signing certificates; we check the RS256 signature, issuer {@code https://securetoken.google.com/<project>},
 * audience {@code <project>}, expiry, and that the token came from the phone provider. Certificates
 * are cached and refreshed on an unknown {@code kid} (Google rotates them).
 */
@Component
public class FirebaseTokenVerifier {
    private static final Logger log = LoggerFactory.getLogger(FirebaseTokenVerifier.class);
    private static final Duration CERT_TTL = Duration.ofHours(6);

    public record Verified(String uid, String phoneE164, Instant authTime) {}

    private final ExiWaveProperties.Auth.Firebase cfg;
    private final ObjectMapper mapper;
    private final Clock clock;
    private final RestClient http;
    private final Map<String, Key> keys = new ConcurrentHashMap<>();
    private volatile Instant keysFetchedAt = Instant.EPOCH;

    public FirebaseTokenVerifier(ExiWaveProperties props, ObjectMapper mapper, Clock clock) {
        this.cfg = props.auth().firebase();
        this.mapper = mapper;
        this.clock = clock;
        var f = new org.springframework.http.client.SimpleClientHttpRequestFactory();
        f.setConnectTimeout(Duration.ofSeconds(3));
        f.setReadTimeout(Duration.ofSeconds(5));
        this.http = RestClient.builder().requestFactory(f).build();
    }

    public boolean enabled() { return cfg != null && cfg.enabled(); }

    public Verified verify(String idToken) {
        if (!enabled()) throw new ApiException(ErrorCode.VALIDATION_FAILED, "Phone verification is not available right now.");
        if (idToken == null || idToken.isBlank() || idToken.length() > 4096) throw invalid();
        try {
            Jws<Claims> jws = Jwts.parser()
                    .keyLocator(new CertLocator())
                    .requireIssuer("https://securetoken.google.com/" + cfg.projectId())
                    .requireAudience(cfg.projectId())
                    .clock(() -> Date.from(clock.instant()))
                    .clockSkewSeconds(60)
                    .build()
                    .parseSignedClaims(idToken);
            Claims c = jws.getPayload();
            String uid = c.getSubject();
            String phone = c.get("phone_number", String.class);
            Map<?, ?> firebase = c.get("firebase", Map.class);
            String provider = firebase == null ? null : String.valueOf(firebase.get("sign_in_provider"));
            if (uid == null || uid.isBlank() || phone == null || phone.isBlank() || !"phone".equals(provider)) throw invalid();
            Number authTime = c.get("auth_time", Number.class);
            return new Verified(uid, phone, authTime == null ? clock.instant() : Instant.ofEpochSecond(authTime.longValue()));
        } catch (ApiException e) {
            throw e;
        } catch (Exception e) {
            log.info("firebase token rejected: {}", e.getClass().getSimpleName());
            throw invalid();
        }
    }

    private static ApiException invalid() {
        return new ApiException(ErrorCode.VALIDATION_FAILED, "Phone verification failed. Please try again.");
    }

    /** Resolves the signing key for the token's {@code kid}, refreshing Google's certificate set when needed. */
    private final class CertLocator implements Locator<Key> {
        @Override
        public Key locate(io.jsonwebtoken.Header header) {
            String kid = header instanceof ProtectedHeader ph ? ph.getKeyId() : null;
            if (kid == null) return null;
            Key k = keys.get(kid);
            if (k == null || keysFetchedAt.plus(CERT_TTL).isBefore(clock.instant())) {
                refresh();
                k = keys.get(kid);
            }
            return k;
        }
    }

    private synchronized void refresh() {
        try {
            String body = http.get().uri(cfg.certsUrl()).retrieve().body(String.class);
            Map<String, String> pems = mapper.readValue(body, new TypeReference<Map<String, String>>() {});
            CertificateFactory cf = CertificateFactory.getInstance("X.509");
            Map<String, Key> fresh = new ConcurrentHashMap<>();
            for (var e : pems.entrySet()) {
                X509Certificate cert = (X509Certificate) cf.generateCertificate(new ByteArrayInputStream(e.getValue().getBytes(StandardCharsets.US_ASCII)));
                fresh.put(e.getKey(), cert.getPublicKey());
            }
            keys.clear();
            keys.putAll(fresh);
            keysFetchedAt = clock.instant();
        } catch (Exception e) {
            log.warn("could not refresh firebase signing certs: {}", e.getClass().getSimpleName());
        }
    }
}
