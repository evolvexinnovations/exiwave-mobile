package com.exiwave.it;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeAll;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.PostgreSQLContainer;

import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

/**
 * Integration tests run against a real PostgreSQL and Redis. Two ways to supply them:
 *  - environment: EXIWAVE_TEST_DB_URL (+ _USERNAME/_PASSWORD) and EXIWAVE_TEST_REDIS_HOST/_PORT
 *  - otherwise Testcontainers starts postgres:16 and redis:7 (needs Docker).
 */
@SpringBootTest
@AutoConfigureMockMvc
@org.springframework.context.annotation.Import(PushCapture.class)
@ActiveProfiles("test")
public abstract class AbstractIT {
    private static PostgreSQLContainer<?> postgres;
    private static GenericContainer<?> redis;
    private static final AtomicInteger PHONE = new AtomicInteger(1000);
    /** Per-JVM random block so re-runs against a persistent database never reuse an account. */
    private static final int RUN = (int) (Math.random() * 9000) + 1000;

    @Autowired protected MockMvc mvc;
    @Autowired protected ObjectMapper json;
    @Autowired private org.springframework.jdbc.core.JdbcTemplate abstractItJdbc;

    /**
     * 6 Dec: the Exi beta (V89/V90: about 1 in 200 people get Exi) is on in a fresh database. Tests that use Exi for
     * other reasons run with it off; ExiAccessIT switches it on in its own @BeforeEach (which runs after this one).
     */
    @org.junit.jupiter.api.BeforeEach
    void exiBetaOffForOtherTests() { abstractItJdbc.update("update exi_access_settings set beta_enabled = false where id = 1"); }

    @DynamicPropertySource
    static void props(DynamicPropertyRegistry r) {
        String dbUrl = System.getenv("EXIWAVE_TEST_DB_URL");
        if (dbUrl != null) {
            r.add("spring.datasource.url", () -> dbUrl);
            r.add("spring.datasource.username", () -> System.getenv().getOrDefault("EXIWAVE_TEST_DB_USERNAME", "exiwave"));
            r.add("spring.datasource.password", () -> System.getenv().getOrDefault("EXIWAVE_TEST_DB_PASSWORD", "exiwave"));
        } else {
            postgres = new PostgreSQLContainer<>("postgres:16-alpine");
            postgres.start();
            r.add("spring.datasource.url", postgres::getJdbcUrl);
            r.add("spring.datasource.username", postgres::getUsername);
            r.add("spring.datasource.password", postgres::getPassword);
        }
        String redisHost = System.getenv("EXIWAVE_TEST_REDIS_HOST");
        // 29 Dec: production moves to ElastiCache Serverless (cluster mode). EXIWAVE_TEST_REDIS_CLUSTER=host:port,...
        // runs the same tests against a Redis cluster.
        String redisCluster = System.getenv("EXIWAVE_TEST_REDIS_CLUSTER");
        if (redisCluster != null && !redisCluster.isBlank()) {
            r.add("spring.data.redis.cluster.nodes", () -> redisCluster);
        } else if (redisHost != null) {
            r.add("spring.data.redis.host", () -> redisHost);
            r.add("spring.data.redis.port", () -> System.getenv().getOrDefault("EXIWAVE_TEST_REDIS_PORT", "6379"));
        } else {
            redis = new GenericContainer<>("redis:7-alpine").withExposedPorts(6379);
            redis.start();
            r.add("spring.data.redis.host", redis::getHost);
            r.add("spring.data.redis.port", () -> redis.getMappedPort(6379));
        }
    }

    @BeforeAll
    static void quiet() {}

    /** A signed-in user with one device. */
    public record Session(UUID userId, UUID deviceId, String token, String refreshToken, String phone) {}

    protected Session signUp() throws Exception {
        String phone = "+919" + RUN + String.format("%05d", PHONE.incrementAndGet());
        return signIn(phone, null);
    }

    protected Session signIn(String phone, UUID deviceId) throws Exception { return signIn(phone, deviceId, "ANDROID"); }

    /** Strict single-device: one phone + one WEB device per account, so a "second device" in tests must be WEB. */
    protected Session signIn(String phone, UUID deviceId, String platform) throws Exception {
        // Each sign-in comes from its own client address so the per-IP OTP limits (shared Redis) don't collide across tests.
        String ip = "10." + (PHONE.get() % 200 + 1) + "." + ((PHONE.get() / 200) % 250 + 1) + "." + (int) (Math.random() * 250 + 1);
        mvc.perform(post("/api/v1/auth/otp/request").with(r -> { r.setRemoteAddr(ip); return r; })
                .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(Map.of("phoneNumber", phone)))).andExpect(status(200));
        Map<String, Object> body = new java.util.HashMap<>(Map.of("phoneNumber", phone, "code", "123456",
                "device", Map.of("name", "WEB".equals(platform) ? "Chrome" : "Pixel", "platform", platform, "appVersion", "1.0.0")));
        if (deviceId != null) body.put("deviceId", deviceId.toString());
        JsonNode d = data(mvc.perform(post("/api/v1/auth/otp/verify").with(r -> { r.setRemoteAddr(ip); return r; })
                .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body))).andExpect(status(200)).andReturn());
        return new Session(UUID.fromString(d.get("userId").asText()), UUID.fromString(d.get("deviceId").asText()), d.get("token").asText(),
                d.get("refreshToken").asText(), phone);
    }

    protected org.springframework.test.web.servlet.ResultActions postJson(String path, Session as, Object body) throws Exception {
        return mvc.perform(auth(post(path), as).contentType(MediaType.APPLICATION_JSON).content(body == null ? "{}" : json.writeValueAsString(body)));
    }

    protected org.springframework.test.web.servlet.ResultActions postJson(String path, Session as) throws Exception {
        return postJson(path, as, null);
    }

    protected org.springframework.test.web.servlet.ResultActions putJson(String path, Session as, Object body) throws Exception {
        return mvc.perform(auth(put(path), as).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body)));
    }

    protected org.springframework.test.web.servlet.ResultActions patchJson(String path, Session as, Object body) throws Exception {
        return mvc.perform(auth(patch(path), as).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body)));
    }

    protected org.springframework.test.web.servlet.ResultActions getAs(String path, Session as) throws Exception {
        return mvc.perform(auth(get(path), as));
    }

    protected org.springframework.test.web.servlet.ResultActions deleteAs(String path, Session as) throws Exception {
        return mvc.perform(auth(delete(path), as));
    }

    protected static MockHttpServletRequestBuilder auth(MockHttpServletRequestBuilder b, Session as) {
        return as == null ? b : b.header("Authorization", "Bearer " + as.token());
    }

    protected static org.springframework.test.web.servlet.ResultMatcher status(int code) {
        return org.springframework.test.web.servlet.result.MockMvcResultMatchers.status().is(code);
    }

    protected JsonNode data(MvcResult r) throws Exception {
        return json.readTree(r.getResponse().getContentAsString()).get("data");
    }

    protected JsonNode body(MvcResult r) throws Exception {
        return json.readTree(r.getResponse().getContentAsString());
    }
}
