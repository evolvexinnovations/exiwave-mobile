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
 * 29 Dec (owner: "remove eligibility requirement constraint for temporary period"): with the default setting the
 * 1,000-follower and complete-profile rules don't block applying — a brand-new channel (only the owner follows it), no logo
 * or banner gets an order. The rules are still reported (with required=false) so the app can show them.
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
    void newChannel_noFollowers_noLogo_canApply() throws Exception {
        Session owner = signUp(), fan = signUp();
        String id = data(postJson("/api/v1/channels", owner, Map.of("name", "Evolve X Innovations")).andExpect(status(200)).andReturn()).get("id").asText();

        JsonNode e = data(getAs("/api/v1/channels/" + id + "/verification/plan", owner).andExpect(status(200)).andReturn()).get("eligibility");
        assertThat(e.get("followers").asLong()).isLessThan(1000); // just the owner
        assertThat(e.get("hasDescription").asBoolean()).isFalse();
        assertThat(e.get("eligible").asBoolean()).isTrue();
        assertThat(e.get("required").asBoolean()).isFalse();

        // the order goes through (it used to be refused with 409 "needs at least 1000 followers")
        JsonNode order = data(postJson("/api/v1/channels/" + id + "/verification/plan/order", owner, Map.of("plan", "MONTHLY")).andExpect(status(200)).andReturn());
        assertThat(order.get("amountPaise").asLong()).isEqualTo(49_900);
        // still owner only
        postJson("/api/v1/channels/" + id + "/verification/plan/order", fan, Map.of("plan", "MONTHLY")).andExpect(status(403));
    }
}
