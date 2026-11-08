package com.exiwave.it;

import org.junit.jupiter.api.Test;

import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** Abuse checks for order systems with the REAL web client and production network rules: no internal addresses, no plain http. */
@org.springframework.test.context.TestPropertySource(properties = {"exiwave.connect.allow-private-network=false", "exiwave.connect.allow-http=false",
        "exiwave.connect.engine.enabled=false"})
class OrderSystemsSecurityIT extends AbstractIT {
    private String org(Session s) throws Exception {
        return data(postJson("/api/v1/connect/register", s, Map.of("name", "Sec " + UUID.randomUUID().toString().substring(0, 5), "industryCode", "RETAIL", "acceptTerms", true)).andReturn()).get("id").asText();
    }
    private int status(String path, Session s, Map<String, Object> body) throws Exception { return postJson(path, s, body).andReturn().getResponse().getStatus(); }

    @Test
    void internalAndUnsafeAddressesAreRefused() throws Exception {
        Session owner = signUp();
        String o = "/api/v1/connect/orgs/" + org(owner) + "/order-systems";
        for (String base : new String[]{"https://169.254.169.254/latest", "https://127.0.0.1", "https://localhost:8080", "https://10.0.0.5", "http://shop.example.in",
                "https://[::1]/", "file:///etc/passwd", "https://user:pass@shop.example.in"}) {
            assertThat(status(o, owner, Map.of("system", "CUSTOM", "baseUrl", base, "lookupPath", "/o/{order}"))).as(base).isEqualTo(400);
        }
        for (String site : new String[]{"https://127.0.0.1", "http://shop.example.in", "https://shop.example.in/?x=1", "javascript:alert(1)"})
            assertThat(status(o, owner, Map.of("system", "WOOCOMMERCE", "store", site, "token", "ck", "tokenSecret", "cs"))).as(site).isEqualTo(400);
        for (String store : new String[]{"evil.com", "a.b.myshopify.com", "../admin", "shop?x=1.myshopify.com"})
            assertThat(status(o, owner, Map.of("system", "SHOPIFY", "store", store, "token", "shpat_x"))).as(store).isEqualTo(400);
        // the lookup address must say where the order number goes, and requests may only be POST / PUT / PATCH
        assertThat(status(o, owner, Map.of("system", "CUSTOM", "baseUrl", "https://shop.example.in", "lookupPath", "/orders"))).isEqualTo(400);
        assertThat(status(o, owner, Map.of("system", "CUSTOM", "baseUrl", "https://shop.example.in", "lookupPath", "/o/{order}", "updatePath", "/r", "updateMethod", "DELETE"))).isEqualTo(400);
    }
}
