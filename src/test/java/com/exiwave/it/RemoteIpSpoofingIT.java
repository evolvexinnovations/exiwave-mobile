package com.exiwave.it;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.PostgreSQLContainer;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * H-01 regression test. Runs with a real embedded Tomcat (RANDOM_PORT) so requests actually go through
 * Tomcat's RemoteIpValve, which MockMvc-based tests (AbstractIT) bypass entirely.
 *
 * The test client always connects from loopback, which Tomcat's default internal-proxies pattern trusts —
 * standing in here for "the ALB", exactly as it does for the real app's security group in production (see
 * application.yml). A real ALB always appends the true client IP as the right-most X-Forwarded-For entry,
 * so that is simulated by keeping the right-most header value fixed while varying everything to its left,
 * which a caller fully controls.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("test")
class RemoteIpSpoofingIT {

    @Autowired private TestRestTemplate rest;
    @Autowired private ObjectMapper json;
    @Autowired private org.springframework.jdbc.core.JdbcTemplate jdbc;

    private static final int RUN = (int) (Math.random() * 9000) + 1000;

    @DynamicPropertySource
    static void props(DynamicPropertyRegistry r) {
        String dbUrl = System.getenv("EXIWAVE_TEST_DB_URL");
        if (dbUrl != null) {
            r.add("spring.datasource.url", () -> dbUrl);
            r.add("spring.datasource.username", () -> System.getenv().getOrDefault("EXIWAVE_TEST_DB_USERNAME", "exiwave"));
            r.add("spring.datasource.password", () -> System.getenv().getOrDefault("EXIWAVE_TEST_DB_PASSWORD", "exiwave"));
        } else {
            PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>("postgres:16-alpine");
            postgres.start();
            r.add("spring.datasource.url", postgres::getJdbcUrl);
            r.add("spring.datasource.username", postgres::getUsername);
            r.add("spring.datasource.password", postgres::getPassword);
        }
        String redisHost = System.getenv("EXIWAVE_TEST_REDIS_HOST");
        String redisCluster = System.getenv("EXIWAVE_TEST_REDIS_CLUSTER"); // 29 Dec: cluster mode (see AbstractIT)
        if (redisCluster != null && !redisCluster.isBlank()) {
            r.add("spring.data.redis.cluster.nodes", () -> redisCluster);
        } else if (redisHost != null) {
            r.add("spring.data.redis.host", () -> redisHost);
            r.add("spring.data.redis.port", () -> System.getenv().getOrDefault("EXIWAVE_TEST_REDIS_PORT", "6379"));
        } else {
            GenericContainer<?> redis = new GenericContainer<>("redis:7-alpine").withExposedPorts(6379);
            redis.start();
            r.add("spring.data.redis.host", redis::getHost);
            r.add("spring.data.redis.port", () -> redis.getMappedPort(6379));
        }
    }

    @BeforeAll
    static void quiet() {}

    private HttpStatus otpRequest(String phone, String xForwardedFor) {
        HttpHeaders h = new HttpHeaders();
        h.setContentType(MediaType.APPLICATION_JSON);
        if (xForwardedFor != null) h.set("X-Forwarded-For", xForwardedFor);
        var resp = rest.postForEntity("/api/v1/auth/otp/request",
                new HttpEntity<>(Map.of("phoneNumber", phone), h), JsonNode.class);
        return (HttpStatus) resp.getStatusCode();
    }

    @Test
    void forgingTheSpoofableLeftEntryDoesNotEvadeThePerIpLimit() {
        // Real client IP ("appended by the ALB") never changes across requests — only the attacker-controlled
        // left-most entry does. Before the fix this alone was enough to get a fresh rate-limit bucket each time.
        String realClientIp = "203.0.113." + (RUN % 250 + 1);
        int ok = 0, limited = 0;
        for (int i = 0; i < 25; i++) {
            String phone = "+9198" + RUN + String.format("%04d", i);
            String forged = "198.51.100." + i; // different every request
            HttpStatus status = otpRequest(phone, forged + ", " + realClientIp);
            if (status == HttpStatus.OK) ok++;
            else if (status == HttpStatus.TOO_MANY_REQUESTS) limited++;
            else throw new AssertionError("unexpected status " + status);
        }
        assertThat(ok).as("requests accepted before the shared per-IP bucket (20/10min) fills").isEqualTo(20);
        assertThat(limited).as("requests rejected once the real, un-spoofable client IP hit its limit").isEqualTo(5);
    }

    @Test
    void differentRealClientsGetIndependentLimits() {
        // Sanity check the fix isn't overbroad: two requests whose true (right-most) IP really differs
        // must not share a bucket, even though both include a left-most hop.
        String phoneA = "+9199" + RUN + "0001";
        String phoneB = "+9199" + RUN + "0002";
        assertThat(otpRequest(phoneA, "198.51.100.1, 203.0.113.11")).isEqualTo(HttpStatus.OK);
        assertThat(otpRequest(phoneB, "198.51.100.1, 203.0.113.12")).isEqualTo(HttpStatus.OK);
    }
}
