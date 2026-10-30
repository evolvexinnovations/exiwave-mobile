package com.exiwave.it;

import com.exiwave.connect.domain.ConnectEnums.PlatformRole;
import com.exiwave.connect.domain.ConnectRepositories;
import com.exiwave.connect.domain.PlatformAdmin;
import com.fasterxml.jackson.databind.JsonNode;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Milestone 5 (E2E-2): a retailer's catalog is imported from ITS OWN system — here a local stub HTTP server playing
 * that system, clearly a test double — through an HTTP connector and a field mapping; a chat then lists the imported
 * products and hands the customer a checkout link on the retailer's site.
 */
class RetailCatalogIT extends AbstractIT {
    @Autowired ConnectRepositories.PlatformAdmins platformAdmins;
    HttpServer stub;
    final AtomicReference<String> feed = new AtomicReference<>();

    @AfterEach
    void stop() { if (stub != null) stub.stop(0); }

    JsonNode ok(org.springframework.test.web.servlet.ResultActions r) throws Exception {
        var res = r.andReturn();
        assertThat(res.getResponse().getStatus()).as(res.getResponse().getContentAsString()).isEqualTo(200);
        return data(res);
    }
    int code(org.springframework.test.web.servlet.ResultActions r) throws Exception { return r.andReturn().getResponse().getStatus(); }

    static Map<String, Object> node(String id, String type, Map<String, Object> cfg) {
        Map<String, Object> n = new LinkedHashMap<>();
        n.put("id", id); n.put("type", type); n.put("label", id); n.put("position", Map.of("x", 0, "y", 0)); n.put("config", cfg);
        return n;
    }
    static Map<String, Object> edge(String from, String to, String port) { return Map.of("id", from + "-" + to, "source", from, "target", to, "sourceHandle", port); }

    @Test
    void catalogImportsFromTheRetailersSystem_andTheChatSellsWithACheckoutLink() throws Exception {
        // ---- the retailer's own system (stub): /api/products → { data: { products: [...] } }
        feed.set("""
                {"data":{"products":[
                  {"sku":"SKU-1","title":"Linen Shirt","price":"1499.00","currency":"INR","stock":12,"link":"https://shop.example/p/linen","group":"Men"},
                  {"sku":"SKU-2","title":"Silk Saree","price":18999,"currency":"INR","stock":2,"link":"https://evil.example/p/saree","group":"Women"},
                  {"sku":"SKU-3","title":"Cotton Kurta","price":"899.5","currency":"INR","stock":0,"group":"Men"},
                  {"sku":"","title":"No id"},
                  {"sku":"SKU-5","title":"Bad price","price":"12.345","currency":"INR","group":"Men"}
                ]}}""");
        stub = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        stub.createContext("/api/products", ex -> {
            String auth = ex.getRequestHeaders().getFirst("Authorization");
            byte[] b = ("Bearer shop-test-key".equals(auth) ? feed.get() : "{\"error\":\"unauthorized\"}").getBytes(StandardCharsets.UTF_8);
            ex.getResponseHeaders().add("Content-Type", "application/json");
            ex.sendResponseHeaders("Bearer shop-test-key".equals(auth) ? 200 : 401, b.length);
            ex.getResponseBody().write(b);
            ex.close();
        });
        stub.start();
        String base = "http://127.0.0.1:" + stub.getAddress().getPort();

        Session platform = signUp();
        platformAdmins.save(new PlatformAdmin(platform.userId(), PlatformRole.SUPER_ADMIN, null, Instant.now()));
        Session admin = signUp();
        String orgId = ok(postJson("/api/v1/admin/organizations", platform, Map.of("name", "Retail " + UUID.randomUUID().toString().substring(0, 5), "category", "BUSINESS", "adminPhoneNumber", admin.phone()))).get("id").asText();
        ok(postJson("/api/v1/connect/invitations/" + ok(getAs("/api/v1/connect/invitations", admin)).get(0).get("id").asText() + "/accept", admin));
        String o = "/api/v1/connect/orgs/" + orgId;
        ok(patchJson(o, admin, Map.of("profile", Map.of("allowedLinkDomains", List.of("shop.example")))));
        String biz = ok(postJson(o + "/business-accounts", admin, Map.of("handle", "rt" + UUID.randomUUID().toString().substring(0, 6), "displayName", "Retail Test"))).get("id").asText();
        String conn = ok(postJson(o + "/connectors", admin, Map.of("name", "Shop API (stub)", "type", "HTTP_API", "mode", "LIVE", "baseUrl", base, "authType", "BEARER", "secret", "shop-test-key"))).get("id").asText();

        Map<String, Object> mapping = new LinkedHashMap<>(Map.of("externalId", "sku", "name", "title", "price", "price", "currency", "currency", "stock", "stock", "url", "link", "category", "group"));
        // a broken mapping is refused with reasons
        assertThat(code(postJson(o + "/catalog/sources", admin, Map.of("name", "Shop", "connectorId", conn, "mapping", Map.of("title", "x"))))).isEqualTo(400);
        String src = ok(postJson(o + "/catalog/sources", admin, Map.of("name", "Shop", "connectorId", conn, "path", "/api/products", "itemsPath", "data.products",
                "mapping", mapping, "publish", "PUBLISHED"))).get("id").asText();

        // preview: nothing saved
        JsonNode preview = ok(postJson(o + "/catalog/sources/" + src + "/preview", admin));
        assertThat(preview.get("preview")).hasSize(4);                     // the row without an id is dropped; a bad price only drops the price
        assertThat(ok(getAs(o + "/catalog/items", admin)).get("totalItems").asInt()).isZero();

        // sync: 4 imported; bad rows skipped with reasons; the off-domain link dropped; exact prices; stock → availability
        JsonNode s1 = ok(postJson(o + "/catalog/sources/" + src + "/sync", admin));
        assertThat(s1.get("outcome").asText()).isEqualTo("PARTIAL");
        assertThat(s1.get("created").asInt()).isEqualTo(4);
        assertThat(s1.get("skipped").asInt()).isEqualTo(1);
        assertThat(s1.get("warnings").toString()).contains("missing or too long id").contains("SKU-2: link dropped").contains("12.345");
        Map<String, JsonNode> bySku = new HashMap<>();
        for (JsonNode i : ok(getAs(o + "/catalog/items?size=50", admin)).get("items")) bySku.put(i.get("externalId").asText(), i);
        assertThat(bySku.get("SKU-1").get("priceMinor").asLong()).isEqualTo(149900);
        assertThat(bySku.get("SKU-1").get("status").asText()).isEqualTo("PUBLISHED");
        assertThat(bySku.get("SKU-1").get("sourceId").asText()).isEqualTo(src);
        assertThat(bySku.get("SKU-2").get("priceMinor").asLong()).isEqualTo(1899900);
        assertThat(bySku.get("SKU-2").get("availability").asText()).isEqualTo("LIMITED");
        assertThat(bySku.get("SKU-2").path("url").isTextual()).isFalse();
        assertThat(bySku.get("SKU-3").get("availability").asText()).isEqualTo("OUT_OF_STOCK");
        assertThat(bySku.get("SKU-3").get("priceMinor").asLong()).isEqualTo(89950);
        assertThat(bySku.get("SKU-5").path("priceMinor").isNumber()).isFalse();

        // a manual item with a clashing id is never overwritten by the feed
        ok(postJson(o + "/catalog/items", admin, Map.of("type", "PRODUCT", "name", "Handmade Bag", "externalId", "SKU-9", "status", "PUBLISHED")));

        // the retailer's system changes: SKU-3 gone, price change, SKU-9 appears in the feed
        feed.set("""
                {"data":{"products":[
                  {"sku":"SKU-1","title":"Linen Shirt","price":"1299.00","currency":"INR","stock":12,"link":"https://shop.example/p/linen","group":"Men"},
                  {"sku":"SKU-2","title":"Silk Saree","price":18999,"currency":"INR","stock":2,"group":"Women"},
                  {"sku":"SKU-9","title":"Imposter","price":"1.00","currency":"INR"}
                ]}}""");
        JsonNode s2 = ok(postJson(o + "/catalog/sources/" + src + "/sync", admin));
        assertThat(s2.get("updated").asInt()).isEqualTo(2);
        assertThat(s2.get("hidden").asInt()).isEqualTo(2); // SKU-3 and SKU-5
        assertThat(s2.get("warnings").toString()).contains("SKU-9: an item with this id already exists");
        bySku.clear();
        for (JsonNode i : ok(getAs(o + "/catalog/items?size=50", admin)).get("items")) bySku.put(i.get("externalId").asText(), i);
        assertThat(bySku.get("SKU-1").get("priceMinor").asLong()).isEqualTo(129900);
        assertThat(bySku.get("SKU-3").get("status").asText()).isEqualTo("HIDDEN");
        assertThat(bySku.get("SKU-9").get("name").asText()).isEqualTo("Handmade Bag");

        // a failing system: nothing is hidden, the failure is recorded honestly
        stub.removeContext("/api/products");
        JsonNode s3 = ok(postJson(o + "/catalog/sources/" + src + "/sync", admin));
        assertThat(s3.get("outcome").asText()).isEqualTo("FAILED");
        JsonNode listed = ok(getAs(o + "/catalog/sources", admin)).get(0);
        assertThat(listed.get("lastOutcome").asText()).isEqualTo("FAILED");
        assertThat(listed.get("itemCount").asInt()).isEqualTo(2);

        // ---- the chat: products from the imported catalog, then a checkout link on the retailer's site
        Map<String, Object> def = Map.of("nodes", List.of(
                node("greet", "TRIGGER_GREETING", Map.of("businessAccountId", biz, "entry", true)),
                node("plist", "PRODUCT_LIST", Map.of("category", "men", "title", "Men")),
                node("details", "PRODUCT_DETAILS", Map.of("showLink", true)),
                node("buy", "CONFIRMATION", Map.of("text", "Buy {{vars.selectedItem.name}}?")),
                node("checkout", "CHECKOUT_LINK", Map.of("url", "https://shop.example/cart/add?sku={{vars.selectedItem.externalId}}&ref={{customer.name}}", "buttonText", "Pay for {{vars.selectedItem.name}}")),
                node("bye", "END_CONVERSATION", Map.of("text", "Thanks!"))),
                "edges", List.of(edge("greet", "plist", "out"), edge("plist", "details", "selected"), edge("details", "buy", "out"), edge("buy", "checkout", "yes"),
                        edge("checkout", "bye", "out")));
        JsonNode created = ok(postJson(o + "/workflows", admin, Map.of("name", "Shop", "definition", def)));
        assertThat(created.get("validation").get("valid").asBoolean()).as(created.get("validation").toString()).isTrue();
        String wf = created.get("workflow").get("id").asText();

        JsonNode sim = ok(postJson(o + "/workflows/" + wf + "/simulate", admin, Map.of("messages", List.of(Map.of("text", "Hi"), Map.of("text", "1"), Map.of("text", "yes")))));
        JsonNode card = null;
        for (JsonNode l : sim.get("transcript")) if ("bcard".equals(l.path("body").path("kind").asText()) && "checkout".equals(l.get("body").get("bcard").path("id").asText())) card = l.get("body").get("bcard");
        assertThat(card).as(sim.get("transcript").toString()).isNotNull();
        assertThat(card.get("url").asText()).isEqualTo("https://shop.example/cart/add?sku=SKU-1&ref=Test%20customer");
        assertThat(card.get("name").asText()).isEqualTo("Pay for Linen Shirt");
        assertThat(card.get("description").asText()).contains("payment on shop.example").contains("never ask for card details");

        // a checkout link to a domain the organization did not allow — or with a placeholder host — is rejected when building
        Map<String, Object> bad = new LinkedHashMap<>(def);
        bad.put("nodes", List.of(node("greet", "TRIGGER_GREETING", Map.of("businessAccountId", biz)),
                node("c1", "CHECKOUT_LINK", Map.of("url", "https://evil.example/pay")),
                node("c2", "CHECKOUT_LINK", Map.of("url", "https://{{vars.host}}/pay"))));
        bad.put("edges", List.of(edge("greet", "c1", "out"), edge("c1", "c2", "out")));
        JsonNode v = ok(postJson(o + "/workflows", admin, Map.of("name", "Bad shop", "definition", bad))).get("validation");
        assertThat(v.get("valid").asBoolean()).isFalse();
        assertThat(v.toString()).contains("evil.example").contains("must be written out");
    }
}
