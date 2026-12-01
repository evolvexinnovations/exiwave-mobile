package com.exiwave.it;

import com.exiwave.connect.domain.ConnectRepositories;
import com.exiwave.connect.integration.OutboundHttp;
import com.exiwave.connect.orders.OrderSystems;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

import java.util.*;
import java.util.concurrent.CopyOnWriteArrayList;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;

/**
 * Order systems end to end against fake Shopify / WooCommerce / Shiprocket servers: connect, test with a real order number,
 * then the guided setup builds a chat that answers "where is my order" and notes returns on the order.
 */
// The workflow engine is off here: with the fake web client, its workers must not pick up other test classes' executions
// from the shared database.
@org.springframework.test.context.TestPropertySource(properties = "exiwave.connect.engine.enabled=false")
class OrderSystemsIT extends AbstractIT {
    @MockitoBean OutboundHttp http;
    @Autowired OrderSystems orders;
    @Autowired ConnectRepositories.Connectors connectors;
    final List<OutboundHttp.Request> sent = new CopyOnWriteArrayList<>();
    volatile String buyerPhone = "+91 99999 00000";

    static OutboundHttp.Result ok(String body) { return new OutboundHttp.Result("SUCCESS", 200, body, 5, body.length(), null); }
    static OutboundHttp.Result err(int status) { return new OutboundHttp.Result("HTTP_ERROR", status, "{}", 5, 2, "HTTP " + status); }

    @BeforeEach
    void fakeSystems() {
        when(http.send(any())).thenAnswer(inv -> {
            OutboundHttp.Request r = inv.getArgument(0);
            sent.add(r);
            String u = r.url();
            if (u.startsWith("https://mehatha-silk.myshopify.com/admin/api/2024-10/")) {
                if (!"shpat_test".equals(r.headers().get("X-Shopify-Access-Token"))) return err(401);
                if (u.contains("/orders.json") && u.contains("name=%231001")) return ok("{\"orders\":[{\"id\":5551,\"name\":\"#1001\",\"fulfillment_status\":\"fulfilled\",\"tags\":\"vip\",\"note\":\"gift wrap\","
                        + "\"shipping_address\":{\"phone\":\"" + buyerPhone + "\"},"
                        + "\"fulfillments\":[{\"shipment_status\":\"in_transit\",\"tracking_url\":\"https://track.example/abc\",\"tracking_number\":\"AWB1\"}]}]}");
                if (u.contains("/orders.json")) return ok("{\"orders\":[]}");
                if (u.endsWith("/orders/5551.json") && "PUT".equals(r.method())) return ok("{\"order\":{\"id\":5551}}");
            }
            if (u.startsWith("https://mehathasilk.com/wp-json/wc/v3/")) {
                if (!("Basic " + Base64.getEncoder().encodeToString("ck_1:cs_2".getBytes())).equals(r.headers().get("Authorization"))) return err(401);
                if (u.endsWith("/orders/77")) return ok("{\"id\":77,\"status\":\"processing\"}");
                if (u.endsWith("/orders/77/notes")) return new OutboundHttp.Result("SUCCESS", 201, "{\"id\":1}", 5, 8, null);
                return err(404);
            }
            if (u.startsWith("https://apiv2.shiprocket.in/v1/external/")) {
                if (u.endsWith("/auth/login")) return r.body().contains("\"password\":\"sr-pass\"") ? ok("{\"token\":\"T1\"}") : err(400);
                if (!"Bearer T1".equals(r.headers().get("Authorization"))) return err(401);
                if (u.contains("order_id=SR1")) return ok("[{\"tracking_data\":{\"track_status\":1,\"shipment_track\":[{\"current_status\":\"OUT FOR DELIVERY\",\"awb_code\":\"AWB9\",\"edd\":\"2026-11-08\"}],\"track_url\":\"https://shiprocket.co/tracking/AWB9\"}}]");
                return ok("[{\"tracking_data\":{\"track_status\":0,\"error\":\"No activities found\"}}]");
            }
            if (u.startsWith("https://core.testbank.in/v1/")) {   // a bank's own system: no "status" field anywhere
                if (!"Bearer bank-key".equals(r.headers().get("Authorization"))) return err(401);
                if (u.endsWith("/accounts/4321")) return ok("{\"account\":\"4321\",\"balance\":25000.5,\"owner\":{\"name\":\"Ravi\"}}");
                if (u.endsWith("/orders/77")) return ok("{\"id\":77,\"state_of_delivery\":{\"label\":\"Packed\"}}");
                return err(404);
            }
            return err(404);
        });
    }

    private String org(Session s) throws Exception {
        String orgId = data(postJson("/api/v1/connect/register", s, Map.of("name", "Orders " + UUID.randomUUID().toString().substring(0, 5), "industryCode", "RETAIL", "acceptTerms", true)).andReturn()).get("id").asText();
        data(postJson("/api/v1/connect/orgs/" + orgId + "/business-accounts", s, Map.of("handle", "ord" + UUID.randomUUID().toString().replace("-", "").substring(0, 8),
                "displayName", "Order Shop " + UUID.randomUUID().toString().substring(0, 6))).andReturn());
        return orgId;
    }
    private JsonNode okJson(org.springframework.test.web.servlet.ResultActions r) throws Exception {
        var res = r.andReturn().getResponse();
        assertThat(res.getStatus()).as(res.getContentAsString()).isEqualTo(200);
        return json.readTree(res.getContentAsString()).get("data");
    }

    @Test
    void shopify_connectTestAndNoteAReturn() throws Exception {
        Session owner = signUp(), stranger = signUp();
        String orgId = org(owner), o = "/api/v1/connect/orgs/" + orgId + "/order-systems";
        assertThat(postJson(o, owner, Map.of("system", "SHOPIFY", "store", "evil.com/x?", "token", "shpat_test")).andReturn().getResponse().getStatus()).isEqualTo(400);
        JsonNode conn = okJson(postJson(o, owner, Map.of("system", "SHOPIFY", "store", "https://Mehatha-Silk.myshopify.com", "token", "shpat_test")));
        assertThat(conn.get("baseUrl").asText()).isEqualTo("https://mehatha-silk.myshopify.com/admin/api/2024-10");
        assertThat(conn.toString()).doesNotContain("shpat_test");                       // the token is never returned
        String id = conn.get("id").asText();
        assertThat(postJson(o + "/" + id + "/test", stranger, Map.of("orderNumber", "1001")).andReturn().getResponse().getStatus()).isIn(403, 404);

        JsonNode t = okJson(postJson(o + "/" + id + "/test", owner, Map.of("orderNumber", "#1001")));
        assertThat(t.get("found").asBoolean()).isTrue();
        assertThat(t.get("summary").asText()).isEqualTo("Order #1001: On the way.\nTrack it here: https://track.example/abc");
        assertThat(connectors.findById(UUID.fromString(id)).orElseThrow().getStatus().name()).isEqualTo("CONNECTED");
        assertThat(okJson(postJson(o + "/" + id + "/test", owner, Map.of("orderNumber", "9999"))).get("found").asBoolean()).isFalse();

        var c = connectors.findById(UUID.fromString(id)).orElseThrow();
        var rec = orders.record(c, "1001", "RETURN", "Colour is different", UUID.randomUUID(), "n1");
        assertThat(rec.recorded()).isTrue();
        var put = sent.stream().filter(r -> "PUT".equals(r.method())).findFirst().orElseThrow();
        assertThat(put.body()).contains("\"tags\":\"vip, return-requested\"").contains("gift wrap\\n[ExiWave chat] Return requested: Colour is different");
    }

    @Test
    void wooCommerceAndShiprocket() throws Exception {
        Session owner = signUp();
        String orgId = org(owner), o = "/api/v1/connect/orgs/" + orgId + "/order-systems";
        String woo = okJson(postJson(o, owner, Map.of("system", "WOOCOMMERCE", "store", "mehathasilk.com", "token", "ck_1", "tokenSecret", "cs_2"))).get("id").asText();
        assertThat(okJson(postJson(o + "/" + woo + "/test", owner, Map.of("orderNumber", "77"))).get("status").asText()).isEqualTo("Payment received — being packed");
        assertThat(okJson(postJson(o + "/" + woo + "/test", owner, Map.of("orderNumber", "78"))).get("found").asBoolean()).isFalse();
        assertThat(orders.record(connectors.findById(UUID.fromString(woo)).orElseThrow(), "77", "EXCHANGE", "Size M please", UUID.randomUUID(), "n").recorded()).isTrue();

        String sr = okJson(postJson(o, owner, Map.of("system", "SHIPROCKET", "email", "api@shop.in", "password", "sr-pass"))).get("id").asText();
        JsonNode t = okJson(postJson(o + "/" + sr + "/test", owner, Map.of("orderNumber", "SR1")));
        assertThat(t.get("summary").asText()).isEqualTo("Order SR1: Out for delivery. Expected: 2026-11-08.\nTrack it here: https://shiprocket.co/tracking/AWB9");
        assertThat(okJson(postJson(o + "/" + sr + "/test", owner, Map.of("orderNumber", "NOPE"))).get("found").asBoolean()).isFalse();
        // logged in once, token reused
        assertThat(sent.stream().filter(r -> r.url().endsWith("/auth/login")).count()).isEqualTo(1);
        String wrong = okJson(postJson(o, owner, Map.of("system", "SHIPROCKET", "email", "api@shop.in", "password", "bad"))).get("id").asText();
        assertThat(okJson(postJson(o + "/" + wrong + "/test", owner, Map.of("orderNumber", "SR1"))).get("error").asText()).contains("refused");
    }

    @Test
    void guidedSetupBuildsAnOrderStatusAndReturnChat() throws Exception {
        Session owner = signUp();
        String orgId = org(owner), base = "/api/v1/connect/orgs/" + orgId;
        String id = okJson(postJson(base + "/order-systems", owner, Map.of("system", "SHOPIFY", "store", "mehatha-silk", "token", "shpat_test"))).get("id").asText();
        JsonNode draft = okJson(postJson(base + "/workflows/compose", owner, Map.of("name", "Orders chat", "options", List.of(
                Map.of("label", "Track my order", "action", "ORDER_STATUS", "connectorId", id),
                Map.of("label", "Return or exchange", "action", "RETURN", "connectorId", id),
                Map.of("label", "Talk to our team", "action", "HANDOFF")))));
        assertThat(draft.get("validation").get("issues").toString()).doesNotContain("\"ERROR\"");
        String defs = draft.get("definition").toString();
        assertThat(defs).contains("\"ORDER_LOOKUP\"").contains("\"ORDER_UPDATE\"").contains(id);
        String wf = okJson(postJson(base + "/workflows", owner, Map.of("name", "Orders chat", "definition", draft.get("definition")))).get("workflow").get("id").asText();
        String track = okJson(postJson(base + "/workflows/" + wf + "/simulate", owner, Map.of("messages", List.of(Map.of("text", "Hi"), Map.of("text", "1"), Map.of("text", "1001"))))).toString();
        assertThat(track).contains("Please send your order number.").contains("Order 1001: Shipped").contains("Sample answer");
        assertThat(sent).noneMatch(r -> r.url().contains("orders.json?"));     // the simulator never contacts the shop
        String ret = okJson(postJson(base + "/workflows/" + wf + "/simulate", owner, Map.of("messages", List.of(Map.of("text", "Hi"), Map.of("text", "2"), Map.of("text", "1001"), Map.of("text", "Wrong colour"))))).toString();
        assertThat(ret).contains("Please confirm your return or exchange request").contains("Wrong colour");

        // without an order system, "Track my order" still works: the team answers
        JsonNode noConn = okJson(postJson(base + "/workflows/compose", owner, Map.of("options", List.of(Map.of("label", "Track my order", "action", "ORDER_STATUS")))));
        assertThat(noConn.get("definition").toString()).doesNotContain("ORDER_LOOKUP");
        assertThat(noConn.get("toSetUp").toString()).contains("connect your order system");
        // a big order chat is priced by its size (lookup / update steps count 3)
        assertThat(okJson(getAs(base + "/workflows/" + wf + "/plan", owner)).get("heavySteps").asInt()).isEqualTo(2);
    }

    @Test
    void lookItUpInMySystem_tryThenBuildThenSimulate() throws Exception {
        Session owner = signUp();
        String orgId = org(owner), base = "/api/v1/connect/orgs/" + orgId;
        String sys = okJson(postJson(base + "/connectors", owner, Map.of("name", "Core banking", "type", "HTTP_API", "mode", "LIVE",
                "baseUrl", "https://core.testbank.in/v1", "authType", "BEARER", "secret", "bank-key", "config", Map.of()))).get("id").asText();
        // try with a sample answer: every field comes back for the owner to pick
        JsonNode t = okJson(postJson(base + "/order-systems/" + sys + "/try-lookup", owner, Map.of("path", "/accounts/{answer}", "answer", "4321")));
        assertThat(t.get("ok").asBoolean()).isTrue();
        assertThat(t.get("fields").get("balance").asText()).isEqualTo("25000.5");
        assertThat(t.get("fields").get("owner.name").asText()).isEqualTo("Ravi");
        JsonNode miss = okJson(postJson(base + "/order-systems/" + sys + "/try-lookup", owner, Map.of("path", "/accounts/{answer}", "answer", "9999")));
        assertThat(miss.get("ok").asBoolean()).isFalse();
        assertThat(miss.get("error").asText()).contains("nothing for");
        // unsafe addresses are refused; the answer is URL-encoded
        postJson(base + "/order-systems/" + sys + "/try-lookup", owner, Map.of("path", "https://evil.example/{answer}", "answer", "1")).andExpect(status(400));
        postJson(base + "/order-systems/" + sys + "/try-lookup", owner, Map.of("path", "/accounts/1", "answer", "1")).andExpect(status(400));
        okJson(postJson(base + "/order-systems/" + sys + "/try-lookup", owner, Map.of("path", "/accounts/{answer}", "answer", "../admin?x=1")));
        assertThat(sent).anyMatch(r -> r.url().equals("https://core.testbank.in/v1/accounts/..%2Fadmin%3Fx%3D1"));
        // another organization can't use this system
        Session other = signUp();
        String otherOrg = org(other);
        postJson("/api/v1/connect/orgs/" + otherOrg + "/order-systems/" + sys + "/try-lookup", other, Map.of("path", "/accounts/{answer}", "answer", "4321")).andExpect(status(404));

        // the guided setup builds it; Simulate chat shows where each value lands without calling the bank
        JsonNode draft = okJson(postJson(base + "/workflows/compose", owner, Map.of("name", "Bank chat", "options", List.of(
                Map.of("label", "Check balance", "action", "LOOKUP", "connectorId", sys, "lookupPath", "/accounts/{answer}",
                        "reply", "Hi {owner.name}, your balance is ₹{balance}.", "fields", List.of(Map.of("question", "Please send your account number.", "variable", "account"))),
                Map.of("label", "Talk to our team", "action", "HANDOFF")))));
        assertThat(draft.get("validation").get("issues").toString()).doesNotContain("\"ERROR\"");
        assertThat(draft.get("toSetUp").toString()).doesNotContain("Check balance");
        String wf = okJson(postJson(base + "/workflows", owner, Map.of("name", "Bank chat", "definition", draft.get("definition")))).get("workflow").get("id").asText();
        int before = sent.size();
        String sim = okJson(postJson(base + "/workflows/" + wf + "/simulate", owner, Map.of("messages", List.of(Map.of("text", "Hi"), Map.of("text", "1"), Map.of("text", "4321"))))).toString();
        assertThat(sim).contains("Please send your account number.").contains("Hi ‹name›, your balance is ₹‹balance›.");
        assertThat(sent.size()).as("the simulator never calls the bank").isEqualTo(before);
    }

    /** Exi reads plain words and suggests buttons (built-in rules here; no AI provider in tests). Nothing is saved. */
    @Test
    void exiPlansButtonsFromPlainWords() throws Exception {
        Session owner = signUp();
        String orgId = org(owner), base = "/api/v1/connect/orgs/" + orgId;
        JsonNode p = okJson(postJson(base + "/workflows/plan", owner, Map.of("description", "My customers should be able to check their balance, block a card and ask about home loans.")));
        assertThat(p.get("source").asText()).isEqualTo("RULES");
        Map<String, String> byLabel = new java.util.HashMap<>();
        p.get("options").forEach(o -> byLabel.put(o.get("label").asText(), o.get("action").asText()));
        assertThat(byLabel).containsEntry("Check balance", "LOOKUP").containsEntry("Block card", "HANDOFF").containsEntry("Home loans", "FORM");
        assertThat(okJson(getAs(base + "/workflows", owner)).get("totalItems").asInt()).as("nothing saved").isZero();
        postJson(base + "/workflows/plan", owner, Map.of("description", "hi")).andExpect(status(400));
        Session stranger = signUp();
        postJson(base + "/workflows/plan", stranger, Map.of("description", "Customers should be able to check balance")).andExpect(status(404));
    }

    @Test
    void otherSoftwareWithoutAStatusFieldOffersTheFieldsToPick() throws Exception {
        Session owner = signUp();
        String orgId = org(owner), base = "/api/v1/connect/orgs/" + orgId;
        String id = okJson(postJson(base + "/order-systems", owner, Map.of("system", "CUSTOM", "baseUrl", "https://core.testbank.in/v1", "lookupPath", "/orders/{order}",
                "token", "bank-key", "authType", "BEARER"))).get("id").asText();
        JsonNode first = okJson(postJson(base + "/order-systems/" + id + "/test", owner, Map.of("orderNumber", "77")));
        assertThat(first.get("found").asBoolean()).isFalse();
        assertThat(first.get("fields").get("state_of_delivery.label").asText()).as("the answer's fields come back even when no status was recognised").isEqualTo("Packed");
        okJson(putJson(base + "/order-systems/" + id + "/fields", owner, Map.of("statusPath", "state_of_delivery.label")));
        JsonNode again = okJson(postJson(base + "/order-systems/" + id + "/test", owner, Map.of("orderNumber", "77")));
        assertThat(again.get("found").asBoolean()).isTrue();
        assertThat(again.get("summary").asText()).contains("Order 77: Packed");
    }

    @Autowired com.exiwave.identity.UserRepository users;

    @Test
    void aCustomerSeesOnlyTheirOwnOrder_andCanOnlyNoteReturnsOnIt() throws Exception {
        Session owner = signUp(), buyer = signUp(), stranger = signUp();
        String orgId = org(owner);
        String id = okJson(postJson("/api/v1/connect/orgs/" + orgId + "/order-systems", owner, Map.of("system", "SHOPIFY", "store", "mehatha-silk", "token", "shpat_test"))).get("id").asText();
        var c = connectors.findById(UUID.fromString(id)).orElseThrow();
        buyerPhone = users.findById(buyer.userId()).orElseThrow().getPhoneE164();    // the order was placed with the buyer's number

        var mine = orders.lookupFor(c, "1001", buyer.userId(), UUID.randomUUID(), "n");
        assertThat(mine.found()).isTrue();
        assertThat(mine.summary()).contains("On the way");
        assertThat(mine.fields()).isEmpty();                                          // nothing raw goes back into the chat

        var theirs = orders.lookupFor(c, "1001", stranger.userId(), UUID.randomUUID(), "n");
        assertThat(theirs.found()).isFalse();
        assertThat(theirs.notTheirs()).isTrue();
        assertThat(theirs.summary()).isNull();
        assertThat(theirs.trackingUrl()).isNull();
        assertThat(orders.lookupFor(c, "1001", null, UUID.randomUUID(), "n").notTheirs()).isTrue();

        sent.clear();
        assertThat(orders.recordFor(c, "1001", "RETURN", "x", stranger.userId(), UUID.randomUUID(), "n").recorded()).isFalse();
        assertThat(sent).noneMatch(r -> "PUT".equals(r.method()));
        assertThat(orders.recordFor(c, "1001", "RETURN", "x", buyer.userId(), UUID.randomUUID(), "n").recorded()).isTrue();
        // the customer's own number is never sent to the shop
        String buyerDigits = buyerPhone.replaceAll("\\D", "");
        assertThat(sent).noneMatch(r -> r.url().contains(buyerDigits) || (r.body() != null && r.body().contains(buyerDigits)));
    }
}
