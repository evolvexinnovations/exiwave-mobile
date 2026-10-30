package com.exiwave.it;

import com.exiwave.connect.domain.ConnectEnums.PlatformRole;
import com.exiwave.connect.domain.ConnectRepositories;
import com.exiwave.connect.domain.PlatformAdmin;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

import java.io.InputStream;
import java.time.Instant;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Milestone 7: every industry template the console offers (exported from exiwave-web
 * src/console/builder/templates.ts by scripts/export-templates.ts) validates on the real validator once the
 * organization's own pieces are chosen (business account, connector, allowed domain), and every template with a
 * sample conversation runs it in the simulator to the expected end.
 */
class BusinessTemplatesIT extends AbstractIT {
    @Autowired ConnectRepositories.PlatformAdmins platformAdmins;

    JsonNode ok(org.springframework.test.web.servlet.ResultActions r) throws Exception {
        var res = r.andReturn();
        assertThat(res.getResponse().getStatus()).as(res.getResponse().getContentAsString()).isEqualTo(200);
        return data(res);
    }

    @Test
    void industryTemplatesValidateAndTheirSampleChatsRun() throws Exception {
        JsonNode templates;
        try (InputStream in = getClass().getResourceAsStream("/connect/industry-templates.json")) { templates = json.readTree(in); }
        Session platform = signUp();
        platformAdmins.save(new PlatformAdmin(platform.userId(), PlatformRole.SUPER_ADMIN, null, Instant.now()));
        Session admin = signUp();
        String orgId = ok(postJson("/api/v1/admin/organizations", platform, Map.of("name", "Templates " + UUID.randomUUID().toString().substring(0, 5), "category", "BUSINESS", "adminPhoneNumber", admin.phone()))).get("id").asText();
        ok(postJson("/api/v1/connect/invitations/" + ok(getAs("/api/v1/connect/invitations", admin)).get(0).get("id").asText() + "/accept", admin));
        String o = "/api/v1/connect/orgs/" + orgId;
        ok(patchJson(o, admin, Map.of("profile", Map.of("allowedLinkDomains", List.of("your-shop.example", "example.org")))));
        String biz = ok(postJson(o + "/business-accounts", admin, Map.of("handle", "tpl" + UUID.randomUUID().toString().substring(0, 6), "displayName", "Template Co"))).get("id").asText();
        String api = ok(postJson(o + "/connectors", admin, Map.of("name", "Sandbox API", "type", "SANDBOX"))).get("id").asText();
        for (String[] item : List.of(new String[]{"Jobs", "Product Designer"}, new String[]{"Courses", "B.Sc Physics"}, new String[]{"Properties", "2BHK, Gachibowli"},
                new String[]{"Cars", "City Hatchback"}, new String[]{"Men", "Linen Shirt"}))
            ok(postJson(o + "/catalog/items", admin, Map.of("type", "PRODUCT", "name", item[1], "category", item[0], "status", "PUBLISHED", "externalId", "X-" + item[0], "priceMinor", 100000, "currency", "INR")));

        Set<String> industries = new TreeSet<>();
        int simulated = 0;
        for (JsonNode t : templates) {
            String key = t.get("key").asText();
            if (t.get("industry").isNull() && !key.equals("retail")) continue; // the generic automation templates need a form/service set up — covered by ConnectIT
            industries.add(t.get("industry").asText("RETAIL"));
            ObjectNode def = (ObjectNode) t.get("definition").deepCopy();
            for (JsonNode n : def.get("nodes")) {
                ObjectNode cfg = n.has("config") && n.get("config").isObject() ? (ObjectNode) n.get("config") : ((ObjectNode) n).putObject("config");
                String type = n.get("type").asText();
                if (type.startsWith("TRIGGER_GREETING") || type.equals("TRIGGER_KEYWORD") || type.equals("TRIGGER_MESSAGE") || type.equals("TRIGGER_MENU_SELECTION") || type.equals("SEND_ALERT"))
                    cfg.put("businessAccountId", biz);
                if (type.equals("CALL_API")) cfg.put("connectorId", api);
            }
            JsonNode created = ok(postJson(o + "/workflows", admin, Map.of("name", "T " + key, "definition", def)));
            assertThat(created.get("validation").get("valid").asBoolean()).as(key + ": " + created.get("validation")).isTrue();
            // no template ever asks for secrets
            assertThat(def.toString().toLowerCase()).doesNotContain("password\"").doesNotContain("\"otp\"").doesNotContain("cvv");

            JsonNode demo = t.get("demo");
            if (demo == null || demo.isNull()) continue;
            List<Map<String, Object>> messages = new ArrayList<>();
            for (JsonNode m : demo.get("messages")) messages.add(json.convertValue(m, Map.class));
            JsonNode sim = ok(postJson(o + "/workflows/" + created.get("workflow").get("id").asText() + "/simulate", admin, Map.of("messages", messages)));
            StringBuilder said = new StringBuilder();
            for (JsonNode l : sim.get("transcript")) if (l.get("from").asText().equals("business")) said.append(l.get("body").path("text").asText()).append('\n');
            assertThat(sim.get("status").asText()).as(key + " transcript:\n" + said).isEqualTo(demo.get("expectStatus").asText());
            assertThat(said.toString()).as(key).contains(demo.get("expectText").asText());
            simulated++;
        }
        assertThat(industries).contains("RECRUITMENT", "EDUCATION", "CORPORATE", "REAL_ESTATE", "AUTOMOTIVE", "LOGISTICS", "BANKING", "RETAIL");
        assertThat(simulated).isGreaterThanOrEqualTo(6);
    }
}
