package com.exiwave.it;

import com.exiwave.channels.ChannelPlanService;
import com.exiwave.common.crypto.Hashing;
import com.fasterxml.jackson.databind.JsonNode;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.TestPropertySource;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.UUID;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

/**
 * 29 Dec (owner: "remove eligibility requirement constraint for temporary period"); 30 Dec (owner: "remove constraint and
 * set to minimum 2 for now for testing"): with the default settings a channel needs 2 followers to apply, and a complete
 * profile (description, logo, banner) isn't needed.
 */
@TestPropertySource(properties = {
        "exiwave.connect.trust.razorpay.key-id=rzp_test_local", "exiwave.connect.trust.razorpay.key-secret=local-key-secret",
        "exiwave.connect.trust.razorpay.webhook-secret=local-webhook-secret", "exiwave.connect.engine.enabled=false"})
class ChannelVerifyNoRequirements1229IT extends AbstractIT {
    static HttpServer razorpay;

    @DynamicPropertySource
    static void razorpayStub(DynamicPropertyRegistry r) throws Exception {
        razorpay = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        razorpay.createContext("/v1/orders", ex -> {
            String body = new String(ex.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
            long amount = Long.parseLong(body.replaceAll("(?s).*\"amount\"\\s*:\\s*(\\d+).*", "$1"));
            byte[] out = ("{\"id\":\"order_nr" + UUID.randomUUID().toString().substring(0, 12) + "\",\"amount\":" + amount + ",\"currency\":\"INR\",\"status\":\"created\"}").getBytes(StandardCharsets.UTF_8);
            ex.getResponseHeaders().add("Content-Type", "application/json");
            ex.sendResponseHeaders(200, out.length);
            ex.getResponseBody().write(out);
            ex.close();
        });
        razorpay.start();
        r.add("exiwave.connect.trust.razorpay.base-url", () -> "http://127.0.0.1:" + razorpay.getAddress().getPort());
    }

    @AfterAll
    static void stop() { if (razorpay != null) razorpay.stop(0); }

    @Test
    void twoFollowers_noProfile_canApply() throws Exception {
        Session owner = signUp(), fan = signUp(), other = signUp();
        String id = data(postJson("/api/v1/channels", owner, Map.of("name", "Evolve X Innovations")).andExpect(status(200)).andReturn()).get("id").asText();

        JsonNode e = eligibility(id, owner);
        assertThat(e.get("minFollowers").asInt()).isEqualTo(2);
        assertThat(e.get("profileRequired").asBoolean()).isFalse();
        assertThat(e.get("hasDescription").asBoolean()).isFalse();
        long start = e.get("followers").asLong();
        if (start < 2) {
            assertThat(e.get("eligible").asBoolean()).isFalse();
            postJson("/api/v1/channels/" + id + "/verification/plan/order", owner, Map.of("plan", "MONTHLY")).andExpect(status(409));
        }
        for (Session s : new Session[] { fan, other }) {
            if (eligibility(id, owner).get("followers").asLong() >= 2) break;
            mvc.perform(auth(post("/api/v1/channels/" + id + "/follow"), s)).andExpect(status(200));
        }
        e = eligibility(id, owner);
        assertThat(e.get("followers").asLong()).isGreaterThanOrEqualTo(2);
        assertThat(e.get("eligible").asBoolean()).isTrue(); // no description, logo or banner - still fine

        JsonNode order = data(postJson("/api/v1/channels/" + id + "/verification/plan/order", owner, Map.of("plan", "MONTHLY")).andExpect(status(200)).andReturn());
        assertThat(order.get("amountPaise").asLong()).isEqualTo(49_900);
        // still owner only
        postJson("/api/v1/channels/" + id + "/verification/plan/order", fan, Map.of("plan", "MONTHLY")).andExpect(status(403));
    }

    private JsonNode eligibility(String id, Session s) throws Exception {
        return data(getAs("/api/v1/channels/" + id + "/verification/plan", s).andExpect(status(200)).andReturn()).get("eligibility");
    }
}
