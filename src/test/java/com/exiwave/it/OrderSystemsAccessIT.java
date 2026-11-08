package com.exiwave.it;

import org.junit.jupiter.api.Test;

import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** Who may connect and test an order system (test network rules, so no internet is needed). */
@org.springframework.test.context.TestPropertySource(properties = "exiwave.connect.engine.enabled=false")
class OrderSystemsAccessIT extends AbstractIT {
    private String org(Session s) throws Exception {
        return data(postJson("/api/v1/connect/register", s, Map.of("name", "Acc " + UUID.randomUUID().toString().substring(0, 5), "industryCode", "RETAIL", "acceptTerms", true)).andReturn()).get("id").asText();
    }
    private int status(String path, Session s, Map<String, Object> body) throws Exception { return postJson(path, s, body).andReturn().getResponse().getStatus(); }

    @Test
    void onlyManagersOfTheOrganizationCanConnectOrTest() throws Exception {
        Session owner = signUp(), other = signUp();
        String orgId = org(owner), o = "/api/v1/connect/orgs/" + orgId + "/order-systems";
        var res = postJson(o, owner, Map.of("system", "CUSTOM", "baseUrl", "https://127.0.0.1:8443/api", "lookupPath", "/o/{order}")).andReturn().getResponse();
        assertThat(res.getStatus()).as(res.getContentAsString()).isEqualTo(200);
        String id = json.readTree(res.getContentAsString()).get("data").get("id").asText();
        assertThat(status(o, other, Map.of("system", "CUSTOM", "baseUrl", "https://shop.example.in", "lookupPath", "/o/{order}"))).isIn(403, 404);
        assertThat(status(o + "/" + id + "/test", other, Map.of("orderNumber", "1"))).isIn(403, 404);
        // another org's id under your own org is not found
        String mine = "/api/v1/connect/orgs/" + org(other) + "/order-systems/" + id + "/test";
        assertThat(status(mine, other, Map.of("orderNumber", "1"))).isEqualTo(404);
        assertThat(mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post(o + "/" + id + "/test")
                .contentType("application/json").content("{\"orderNumber\":\"1\"}")).andReturn().getResponse().getStatus()).isEqualTo(401);
        // field names for "Other software" are paths, never code
        assertThat(putJson(o + "/" + id + "/fields", owner, Map.of("statusPath", "data.status; drop", "trackingPath", "", "etaPath", "")).andReturn().getResponse().getStatus()).isEqualTo(400);
        assertThat(putJson(o + "/" + id + "/fields", owner, Map.of("statusPath", "data.items[0].status")).andReturn().getResponse().getStatus()).isEqualTo(200);
    }
}
