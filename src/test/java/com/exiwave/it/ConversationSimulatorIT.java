package com.exiwave.it;

import com.exiwave.connect.domain.ConnectEnums.PlatformRole;
import com.exiwave.connect.domain.ConnectRepositories;
import com.exiwave.connect.domain.PlatformAdmin;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

import java.time.Instant;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;

/** Milestone 2: conversation workflows validate, publish, refuse batch runs, and simulate a real chat against the org catalog. */
class ConversationSimulatorIT extends AbstractIT {
    @Autowired ConnectRepositories.PlatformAdmins platformAdmins;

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
    void retailWelcomeFlow_simulatesAgainstTheCatalog_andCannotBeRunAsABatchJob() throws Exception {
        Session platform = signUp();
        platformAdmins.save(new PlatformAdmin(platform.userId(), PlatformRole.SUPER_ADMIN, null, Instant.now()));
        Session admin = signUp();
        String orgId = ok(postJson("/api/v1/admin/organizations", platform, Map.of("name", "Sim Shop " + UUID.randomUUID().toString().substring(0, 5), "category", "BUSINESS", "adminPhoneNumber", admin.phone()))).get("id").asText();
        ok(postJson("/api/v1/connect/invitations/" + ok(getAs("/api/v1/connect/invitations", admin)).get(0).get("id").asText() + "/accept", admin));
        String o = "/api/v1/connect/orgs/" + orgId;
        ok(patchJson(o, admin, Map.of("profile", Map.of("allowedLinkDomains", List.of("shop.example")))));
        String biz = ok(postJson(o + "/business-accounts", admin, Map.of("handle", "sim" + UUID.randomUUID().toString().substring(0, 6), "displayName", "Sim Shop"))).get("id").asText();
        ok(postJson(o + "/catalog/items", admin, Map.of("type", "PRODUCT", "name", "Linen Shirt", "category", "Men", "priceMinor", 149900, "currency", "INR", "url", "https://shop.example/p/1", "status", "PUBLISHED", "actionType", "OPEN_URL")));
        ok(postJson(o + "/catalog/items", admin, Map.of("type", "PRODUCT", "name", "Hidden Draft", "category", "Men", "status", "DRAFT")));

        Map<String, Object> def = Map.of("nodes", List.of(
                node("greet", "TRIGGER_GREETING", Map.of("businessAccountId", biz, "entry", true)),
                node("welcome", "SEND_TEXT", Map.of("text", "Welcome to {{business.name}}!")),
                node("menu", "SERVICE_MENU", Map.of("title", "What would you like to do?", "options", List.of(Map.of("id", "shop", "label", "Shop Products"), Map.of("id", "help", "label", "Contact Support")))),
                node("plist", "PRODUCT_LIST", Map.of("category", "men")),
                node("details", "PRODUCT_DETAILS", Map.of("showLink", true)),
                node("bye", "END_CONVERSATION", Map.of("offerMenu", true)),
                node("hand", "HANDOFF", Map.of())),
                "edges", List.of(edge("greet", "welcome", "out"), edge("welcome", "menu", "out"), edge("menu", "plist", "shop"), edge("plist", "details", "selected"),
                        edge("details", "bye", "out"), edge("menu", "hand", "help")));
        JsonNode created = ok(postJson(o + "/workflows", admin, Map.of("name", "Welcome", "definition", def)));
        String wf = created.get("workflow").get("id").asText();
        assertThat(created.get("validation").get("valid").asBoolean()).as(created.get("validation").toString()).isTrue();

        // node catalogue advertises dynamic ports for menus
        JsonNode types = ok(getAs("/api/v1/connect/node-types", admin));
        JsonNode menuSpec = null;
        for (JsonNode t : types) if (t.get("type").asText().equals("SERVICE_MENU")) menuSpec = t;
        assertThat(menuSpec.get("kind").asText()).isEqualTo("CONVERSATION");
        assertThat(menuSpec.get("portField").asText()).isEqualTo("options");

        // a non-greeting does not start it; "Hi" does
        JsonNode miss = ok(postJson(o + "/workflows/" + wf + "/simulate", admin, Map.of("messages", List.of(Map.of("text", "where is my order 42?")))));
        assertThat(miss.get("status").asText()).isEqualTo("NOT_STARTED");
        assertThat(miss.get("transcript").get(1).get("note").asText()).contains("must be a greeting");

        JsonNode sim = ok(postJson(o + "/workflows/" + wf + "/simulate", admin, Map.of("messages", List.of(Map.of("text", "Hi"), Map.of("choice", "shop"), Map.of("text", "1")))));
        List<String> kinds = new ArrayList<>();
        sim.get("transcript").forEach(l -> { if (l.get("from").asText().equals("business")) kinds.add(l.get("body").path("kind").asText("text")); });
        assertThat(kinds).containsExactly("text", "bmenu", "bproducts", "bcard", "bbuttons");
        JsonNode products = null;
        for (JsonNode l : sim.get("transcript")) if ("bproducts".equals(l.path("body").path("kind").asText())) products = l.get("body").get("bproducts").get("items");
        assertThat(products).hasSize(1);                                  // the DRAFT item is never shown
        assertThat(products.get(0).get("price").asText()).isEqualTo("1499.00");
        assertThat(sim.get("status").asText()).isEqualTo("ENDED");
        assertThat(sim.get("transcript").get(1).get("body").get("text").asText()).isEqualTo("Welcome to Sim Shop!");

        // handoff is simulated, nothing is created
        JsonNode hand = ok(postJson(o + "/workflows/" + wf + "/simulate", admin, Map.of("messages", List.of(Map.of("text", "hello"), Map.of("text", "contact support")))));
        assertThat(hand.get("status").asText()).isEqualTo("HANDOFF");
        assertThat(ok(getAs(o + "/tasks", admin)).get("totalItems").asLong()).isZero();

        // chat workflows can't be started as batch runs; they still publish
        assertThat(code(postJson(o + "/workflows/" + wf + "/test", admin, Map.of()))).isEqualTo(400);
        ok(postJson(o + "/workflows/" + wf + "/publish", admin, Map.of()));
        assertThat(code(postJson(o + "/workflows/" + wf + "/runs", admin, Map.of("input", Map.of())))).isEqualTo(400);

        // another organization cannot simulate it
        Session other = signUp();
        assertThat(code(postJson(o + "/workflows/" + wf + "/simulate", other, Map.of("messages", List.of(Map.of("text", "Hi")))))).isEqualTo(404);

        // a chat step under a manual trigger is a validation error
        JsonNode bad = ok(postJson(o + "/workflows", admin, Map.of("name", "Bad", "definition", Map.of("nodes", List.of(node("m", "TRIGGER_MANUAL", Map.of()),
                node("t", "SEND_TEXT", Map.of("text", "x"))), "edges", List.of(edge("m", "t", "out"))))));
        assertThat(bad.get("validation").get("valid").asBoolean()).isFalse();
    }
}
