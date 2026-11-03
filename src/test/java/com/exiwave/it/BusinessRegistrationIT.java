package com.exiwave.it;

import com.exiwave.connect.domain.ConnectEnums.PlatformRole;
import com.exiwave.connect.domain.ConnectRepositories;
import com.exiwave.connect.domain.PlatformAdmin;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.context.TestPropertySource;

import java.time.Instant;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * "Register your business" end to end with the trust gate ON: industry catalogue (master data, editable without code),
 * self-registration as ORG_OWNER with per-person limits, tenant isolation, channel capability discovery, and the rule that
 * a self-registered business builds freely but publishes only after verification + plan.
 */
@TestPropertySource(properties = {"exiwave.connect.trust.enforce=true", "exiwave.connect.trust.max-self-registered=2",
        // Background workers off: other test contexts (gate OFF) share this database; this one must not answer their chats.
        "exiwave.connect.engine.enabled=false"})
class BusinessRegistrationIT extends AbstractIT {
    @Autowired ConnectRepositories.PlatformAdmins platformAdmins;

    JsonNode ok(org.springframework.test.web.servlet.ResultActions r) throws Exception {
        var res = r.andReturn();
        assertThat(res.getResponse().getStatus()).as(res.getResponse().getContentAsString()).isEqualTo(200);
        return data(res);
    }
    String fail(org.springframework.test.web.servlet.ResultActions r, int status) throws Exception {
        var res = r.andReturn();
        assertThat(res.getResponse().getStatus()).as(res.getResponse().getContentAsString()).isEqualTo(status);
        return res.getResponse().getContentAsString();
    }
    static Map<String, Object> reg(String name, String sector, String sub) {
        Map<String, Object> m = new LinkedHashMap<>(Map.of("name", name, "industryCode", sector, "acceptTerms", true));
        if (sub != null) m.put("subIndustryCode", sub);
        return m;
    }

    @Test
    void anyoneRegistersTheirBusiness_buildsFreely_butPublishesOnlyWhenVerifiedAndPaid() throws Exception {
        Session owner = signUp(), stranger = signUp();

        // ---- the catalogue: sectors with sub-industries, families for the verification rules
        JsonNode tree = ok(getAs("/api/v1/connect/industries", owner));
        assertThat(tree.size()).isGreaterThanOrEqualTo(30);
        JsonNode health = null;
        for (JsonNode s : tree) if ("HEALTHCARE".equals(s.get("code").asText())) health = s;
        assertThat(health).isNotNull();
        assertThat(health.get("family").asText()).isEqualTo("HEALTHCARE");
        assertThat(health.get("subIndustries").toString()).contains("HOSPITALS").contains("DIAGNOSTIC_CENTRES");

        // ---- registration: validation
        fail(postJson("/api/v1/connect/register", owner, reg("City Care", "NOPE", null)), 400);
        assertThat(fail(postJson("/api/v1/connect/register", owner, reg("City Care", "RETAIL", "HOSPITALS")), 400)).contains("doesn't belong to");
        Map<String, Object> noTerms = reg("City Care", "HEALTHCARE", "HOSPITALS"); noTerms.put("acceptTerms", false);
        fail(postJson("/api/v1/connect/register", owner, noTerms), 400);

        Map<String, Object> ok = reg("City Care Hospital", "HEALTHCARE", "HOSPITALS");
        ok.put("website", "https://www.citycare-hospital.in");
        JsonNode org = ok(postJson("/api/v1/connect/register", owner, ok));
        String orgId = org.get("id").asText();
        assertThat(org.get("profile").get("industryCode").asText()).isEqualTo("HEALTHCARE");
        assertThat(org.get("profile").get("subIndustryName").asText()).isEqualTo("Hospitals");
        assertThat(org.get("profile").get("industry").asText()).isEqualTo("HEALTHCARE");
        assertThat(org.get("profile").get("selfRegistered").asBoolean()).isTrue();
        assertThat(org.get("profile").get("allowedLinkDomains").toString()).contains("citycare-hospital.in");
        JsonNode me = ok(getAs("/api/v1/connect/me", owner));
        assertThat(me.get("memberships").toString()).contains(orgId).contains("ORG_OWNER");

        // ---- tenant isolation: a stranger doesn't learn it exists
        fail(getAs("/api/v1/connect/orgs/" + orgId, stranger), 404);
        fail(getAs("/api/v1/connect/orgs/" + orgId + "/channels", stranger), 404);

        // ---- the owner builds: business account (the channel) and a welcome workflow
        String o = "/api/v1/connect/orgs/" + orgId;
        JsonNode biz = ok(postJson(o + "/business-accounts", owner, Map.of("handle", "cc" + UUID.randomUUID().toString().substring(0, 6), "displayName", "City Care Hospital")));
        assertThat(biz.get("category").asText()).isEqualTo("HEALTHCARE");   // defaults to the organization's family
        JsonNode chans = ok(getAs(o + "/channels", owner));
        assertThat(chans.toString()).contains("EXIWAVE_APP").contains("WAITING_FOR_VERIFICATION_OR_PLAN");
        Map<String, Object> def = Map.of("nodes", List.of(
                Map.of("id", "g", "type", "TRIGGER_GREETING", "label", "Hi", "position", Map.of("x", 0, "y", 0), "config", Map.of("businessAccountId", biz.get("id").asText(), "entry", true)),
                Map.of("id", "m", "type", "SERVICE_MENU", "label", "Menu", "position", Map.of("x", 0, "y", 100), "config", Map.of("title", "How can we help?",
                        "options", List.of(Map.of("id", "appt", "label", "Book an appointment"), Map.of("id", "lab", "label", "Lab reports"))))),
                "edges", List.of(Map.of("id", "e", "source", "g", "target", "m", "sourceHandle", "out")));
        String wf = ok(postJson(o + "/workflows", owner, Map.of("name", "Welcome", "definition", def))).get("workflow").get("id").asText();
        assertThat(ok(postJson(o + "/workflows/" + wf + "/simulate", owner, Map.of("messages", List.of(Map.of("text", "Hi"))))).toString()).contains("Book an appointment");
        // … but can't go live before verification + plan
        assertThat(fail(postJson(o + "/workflows/" + wf + "/publish", owner, Map.of()), 422)).contains("verified");

        // ---- per-person limit (2 in this test)
        ok(postJson("/api/v1/connect/register", owner, reg("City Care Labs", "HEALTHCARE", "DIAGNOSTIC_CENTRES")));
        assertThat(fail(postJson("/api/v1/connect/register", owner, reg("Third One", "RETAIL", null)), 429)).contains("up to 2");

        // ---- industry profile can be changed by the owner (validated against the catalogue)
        JsonNode upd = ok(patchJson(o, owner, Map.of("profile", Map.of("industryCode", "HEALTHCARE", "subIndustryCode", "CLINICS"))));
        assertThat(upd.get("profile").get("subIndustryCode").asText()).isEqualTo("CLINICS");
        fail(patchJson(o, owner, Map.of("profile", Map.of("industryCode", "HEALTHCARE", "subIndustryCode", "SCHOOLS"))), 400);
    }

    @Test
    void platformAdminsExtendTheCatalogueWithoutCode_andChannelsDescribeTheirCapabilities() throws Exception {
        Session admin = signUp(), user = signUp();
        platformAdmins.save(new PlatformAdmin(admin.userId(), PlatformRole.SUPER_ADMIN, null, Instant.now()));
        String code = "PET_CARE_" + UUID.randomUUID().toString().substring(0, 6).toUpperCase().replace('-', '_');
        fail(postJson("/api/v1/admin/industries", user, Map.of("code", code, "parentCode", "RETAIL", "name", "Pet care")), 403);
        fail(postJson("/api/v1/admin/industries", admin, Map.of("code", "pet care", "name", "Pet care")), 400);
        JsonNode created = ok(postJson("/api/v1/admin/industries", admin, Map.of("code", code, "parentCode", "RETAIL", "name", "Pet care", "labels", Map.of("hi", "पालतू देखभाल"))));
        assertThat(created.get("family").asText()).isEqualTo("RETAIL");                    // inherited from the sector
        assertThat(created.get("labels").get("hi").asText()).isEqualTo("पालतू देखभाल");
        assertThat(ok(getAs("/api/v1/connect/industries", user)).toString()).contains(code);
        ok(postJson("/api/v1/connect/register", user, reg("Happy Paws", "RETAIL", code)));
        ok(patchJson("/api/v1/admin/industries/" + code, admin, Map.of("active", false)));
        assertThat(ok(getAs("/api/v1/connect/industries", user)).toString()).doesNotContain(code);
        assertThat(ok(getAs("/api/v1/admin/industries", admin)).toString()).contains(code);
        fail(postJson("/api/v1/connect/register", user, reg("Paws 2", "RETAIL", code)), 400);  // retired: can't be chosen any more

        JsonNode ch = ok(getAs("/api/v1/connect/channels", user));
        String channels = ch.get("channels").toString();
        assertThat(channels).contains("\"code\":\"EXIWAVE_APP\"").contains("\"availability\":\"LIVE\"");
        assertThat(channels).contains("\"code\":\"WHATSAPP\"").contains("NEEDS_PROVIDER");
        JsonNode menu = null;
        for (JsonNode s : ch.get("steps")) if ("SERVICE_MENU".equals(s.get("nodeType").asText())) menu = s;
        assertThat(menu).isNotNull();
        assertThat(menu.get("byChannel").get("EXIWAVE_APP").asText()).isEqualTo("NATIVE");
        assertThat(menu.get("byChannel").get("SMS").asText()).isEqualTo("FALLBACK");
        assertThat(menu.get("notes").get("SMS").asText()).contains("numbered");
    }
}
