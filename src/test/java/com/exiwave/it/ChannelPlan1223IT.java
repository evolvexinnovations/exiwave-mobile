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
 * 23 Dec (owner mockup 5–6): paid channel verification — eligibility, Monthly ₹499 / Yearly ₹4,999 through Razorpay
 * (a local stand-in for the Orders API; real signature maths), priority review, badge until the plan ends, renewal,
 * webhook idempotency and amount tampering, refund-due on rejection, expiry.
 */
@TestPropertySource(properties = {
        "exiwave.connect.trust.razorpay.key-id=rzp_test_local", "exiwave.connect.trust.razorpay.key-secret=local-key-secret",
        "exiwave.connect.trust.razorpay.webhook-secret=local-webhook-secret", "exiwave.connect.engine.enabled=false",
        "exiwave.channel-verification.require-eligibility=true", // the long-term rule (30 Dec: production uses 2 followers, no profile)
        "exiwave.channel-verification.min-followers=1000", "exiwave.channel-verification.require-profile=true"})
class ChannelPlan1223IT extends AbstractIT {
    static HttpServer razorpay;

    @DynamicPropertySource
    static void razorpayStub(DynamicPropertyRegistry r) throws Exception {
        razorpay = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        razorpay.createContext("/v1/orders", ex -> {
            String body = new String(ex.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
            long amount = Long.parseLong(body.replaceAll("(?s).*\"amount\"\\s*:\\s*(\\d+).*", "$1"));
            byte[] out = ("{\"id\":\"order_ch" + UUID.randomUUID().toString().substring(0, 12) + "\",\"amount\":" + amount + ",\"currency\":\"INR\",\"status\":\"created\"}").getBytes(StandardCharsets.UTF_8);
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

    @Autowired JdbcTemplate jdbc;
    @Autowired ChannelPlanService plans;

    static final byte[] PNG = {(byte) 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3, 4};

    private String channel(Session owner) throws Exception {
        return data(postJson("/api/v1/channels", owner, Map.of("name", "Evolve X Innovations", "description", "Tech & Innovation updates")).andExpect(status(200)).andReturn()).get("id").asText();
    }

    private void followers(String channelId, int n) {
        jdbc.update("insert into channel_follow (channel_id, user_id, muted, followed_at) select ?, gen_random_uuid(), false, now() from generate_series(1, ?)",
                UUID.fromString(channelId), n);
    }

    private JsonNode overview(String id, Session s) throws Exception {
        return data(getAs("/api/v1/channels/" + id + "/verification/plan", s).andExpect(status(200)).andReturn());
    }

    private String sign(String orderId, String paymentId) { return Hashing.hmacSha256Hex("local-key-secret", orderId + "|" + paymentId); }

    @Test
    void eligibility_pay_priorityReview_badgeUntilPlanEnd_renewal() throws Exception {
        Session owner = signUp(), fan = signUp(), reviewer = signUp();
        String id = channel(owner);

        // plans and eligibility (nothing done yet)
        JsonNode o = overview(id, owner);
        assertThat(o.get("plans").get(0).get("amountPaise").asLong()).isEqualTo(49_900);
        assertThat(o.get("plans").get(1).get("amountPaise").asLong()).isEqualTo(499_900);
        assertThat(o.get("plans").get(1).get("savePercent").asInt()).isEqualTo(17);
        assertThat(o.get("eligibility").get("eligible").asBoolean()).isFalse();
        assertThat(o.get("paymentsEnabled").asBoolean()).isTrue();
        getAs("/api/v1/channels/" + id + "/verification/plan", fan).andExpect(status(403));
        // not eligible yet → no order (followers, logo, banner missing)
        fail(postJson("/api/v1/channels/" + id + "/verification/plan/order", owner, Map.of("plan", "MONTHLY")), 409);

        followers(id, 1000);
        mvc.perform(auth(put("/api/v1/channels/" + id + "/avatar").contentType(MediaType.IMAGE_PNG).content(PNG), owner)).andExpect(status(200));
        mvc.perform(auth(put("/api/v1/channels/" + id + "/banner").contentType(MediaType.IMAGE_PNG).content(PNG), owner)).andExpect(status(200));
        assertThat(overview(id, owner).get("eligibility").get("eligible").asBoolean()).isTrue();

        // only the owner pays; the amount comes from the server
        fail(postJson("/api/v1/channels/" + id + "/verification/plan/order", fan, Map.of("plan", "YEARLY")), 403);
        JsonNode order = data(postJson("/api/v1/channels/" + id + "/verification/plan/order", owner, Map.of("plan", "YEARLY")).andExpect(status(200)).andReturn());
        assertThat(order.get("amountPaise").asLong()).isEqualTo(499_900);
        assertThat(order.get("keyId").asText()).isEqualTo("rzp_test_local");
        String orderId = order.get("orderId").asText();

        // a forged signature is refused; the real one files a PRIORITY request
        fail(postJson("/api/v1/channels/" + id + "/verification/plan/confirm", owner, Map.of("orderId", orderId, "paymentId", "pay_1", "signature", "deadbeef")), 403);
        JsonNode after = data(postJson("/api/v1/channels/" + id + "/verification/plan/confirm", owner,
                Map.of("orderId", orderId, "paymentId", "pay_1", "signature", sign(orderId, "pay_1"))).andExpect(status(200)).andReturn());
        assertThat(after.get("latest").get("status").asText()).isEqualTo("PENDING");
        assertThat(after.get("latest").get("plan").asText()).isEqualTo("YEARLY");
        assertThat(after.get("verified").asBoolean()).isFalse();
        // confirming again changes nothing (one request, one payment)
        postJson("/api/v1/channels/" + id + "/verification/plan/confirm", owner, Map.of("orderId", orderId, "paymentId", "pay_1", "signature", sign(orderId, "pay_1"))).andExpect(status(200));
        assertThat(jdbc.queryForObject("select count(*) from channel_verification_request where channel_id = ?", Integer.class, UUID.fromString(id))).isEqualTo(1);
        // can't pay twice while waiting
        fail(postJson("/api/v1/channels/" + id + "/verification/plan/order", owner, Map.of("plan", "MONTHLY")), 409);

        // reviewer: paid requests come first; approval verifies for a year
        jdbc.update("insert into platform_role (user_id, role, granted_at) values (?, 'VERIFICATION_REVIEWER', now())", reviewer.userId());
        JsonNode first = data(getAs("/api/v1/channels/verification/queue", reviewer).andExpect(status(200)).andReturn()).get("items").get(0);
        assertThat(first.get("plan").asText()).isEqualTo("YEARLY");
        String reqId = data(getAs("/api/v1/channels/verification/queue", reviewer).andReturn()).get("items").findValues("id").stream()
                .map(JsonNode::asText).filter(x -> jdbc.queryForObject("select channel_id from channel_verification_request where id = ?::uuid", UUID.class, x).toString().equals(id))
                .findFirst().orElseThrow();
        postJson("/api/v1/channels/verification/" + reqId + "/decision", reviewer, Map.of("approve", true)).andExpect(status(200));
        JsonNode v = overview(id, owner);
        assertThat(v.get("verified").asBoolean()).isTrue();
        assertThat(v.get("plan").asText()).isEqualTo("YEARLY");
        long days = java.time.Duration.between(java.time.Instant.now(), java.time.Instant.parse(v.get("verifiedUntil").asText())).toDays();
        assertThat(days).isBetween(363L, 365L);
        assertThat(v.get("canRenew").asBoolean()).isTrue();

        // renewal: paying again extends the end date at once, no new review
        String o2 = data(postJson("/api/v1/channels/" + id + "/verification/plan/order", owner, Map.of("plan", "MONTHLY")).andExpect(status(200)).andReturn()).get("orderId").asText();
        JsonNode renewed = data(postJson("/api/v1/channels/" + id + "/verification/plan/confirm", owner, Map.of("orderId", o2, "paymentId", "pay_2", "signature", sign(o2, "pay_2"))).andExpect(status(200)).andReturn());
        long days2 = java.time.Duration.between(java.time.Instant.now(), java.time.Instant.parse(renewed.get("verifiedUntil").asText())).toDays();
        assertThat(days2).isBetween(393L, 395L);
        assertThat(jdbc.queryForObject("select count(*) from channel_verification_request where channel_id = ?", Integer.class, UUID.fromString(id))).isEqualTo(1);

        // expiry: once the plan ends, the daily job removes the badge
        jdbc.update("update channel set verified_until = now() - interval '1 minute' where id = ?", UUID.fromString(id));
        assertThat(plans.expire()).isGreaterThanOrEqualTo(1);
        assertThat(overview(id, owner).get("verified").asBoolean()).isFalse();
    }

    @Test
    void webhook_paysTheOrder_once_tamperedAmountRefused_rejectionMarksRefund() throws Exception {
        Session owner = signUp(), reviewer = signUp();
        String id = channel(owner);
        followers(id, 1200);
        mvc.perform(auth(put("/api/v1/channels/" + id + "/avatar").contentType(MediaType.IMAGE_PNG).content(PNG), owner)).andExpect(status(200));
        mvc.perform(auth(put("/api/v1/channels/" + id + "/banner").contentType(MediaType.IMAGE_PNG).content(PNG), owner)).andExpect(status(200));
        String orderId = data(postJson("/api/v1/channels/" + id + "/verification/plan/order", owner, Map.of("plan", "MONTHLY")).andExpect(status(200)).andReturn()).get("orderId").asText();

        // the app was closed before the checkout handler ran: Razorpay's signed webhook pays it
        String tampered = "{\"event\":\"payment.captured\",\"payload\":{\"payment\":{\"entity\":{\"id\":\"pay_w\",\"order_id\":\"" + orderId + "\",\"amount\":100,\"currency\":\"INR\"}}}}";
        webhook(tampered).andExpect(status(200));
        assertThat(jdbc.queryForObject("select status from channel_verification_payment where provider_order_id = ?", String.class, orderId)).isEqualTo("AWAITING");
        String body = "{\"event\":\"payment.captured\",\"payload\":{\"payment\":{\"entity\":{\"id\":\"pay_w\",\"order_id\":\"" + orderId + "\",\"amount\":49900,\"currency\":\"INR\"}}}}";
        webhook(body).andExpect(status(200));
        webhook(body).andExpect(status(200)); // delivered twice
        assertThat(jdbc.queryForObject("select status from channel_verification_payment where provider_order_id = ?", String.class, orderId)).isEqualTo("USED");
        assertThat(jdbc.queryForObject("select count(*) from channel_verification_request where channel_id = ? and plan = 'MONTHLY'", Integer.class, UUID.fromString(id))).isEqualTo(1);

        // a rejected paid request → the payment is marked for refund
        jdbc.update("insert into platform_role (user_id, role, granted_at) values (?, 'VERIFICATION_REVIEWER', now())", reviewer.userId());
        UUID reqId = jdbc.queryForObject("select id from channel_verification_request where channel_id = ?", UUID.class, UUID.fromString(id));
        postJson("/api/v1/channels/verification/" + reqId + "/decision", reviewer, Map.of("approve", false, "note", "Not an original channel")).andExpect(status(200));
        assertThat(jdbc.queryForObject("select status from channel_verification_payment where provider_order_id = ?", String.class, orderId)).isEqualTo("REFUND_DUE");
        assertThat(overview(id, owner).get("latest").get("reviewNote").asText()).isEqualTo("Not an original channel");
    }

    private org.springframework.test.web.servlet.ResultActions webhook(String body) throws Exception {
        return mvc.perform(post("/api/v1/public/billing/razorpay/webhook").contentType(MediaType.APPLICATION_JSON).content(body)
                .header("X-Razorpay-Signature", Hashing.hmacSha256Hex("local-webhook-secret", body)));
    }

    private void fail(org.springframework.test.web.servlet.ResultActions r, int code) throws Exception { r.andExpect(status(code)); }
}
