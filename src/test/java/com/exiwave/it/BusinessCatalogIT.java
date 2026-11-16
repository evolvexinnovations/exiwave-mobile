package com.exiwave.it;

import com.exiwave.connect.business.AgentKeyMaterial;
import com.exiwave.connect.business.BusinessAccountService;
import com.exiwave.connect.business.Nacl;
import com.exiwave.connect.business.X3dh;
import com.exiwave.connect.domain.ConnectEnums.PlatformRole;
import com.exiwave.connect.domain.ConnectRepositories;
import com.exiwave.connect.domain.PlatformAdmin;
import com.exiwave.identity.UserRepository;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

import java.time.Instant;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;

/** Milestone 1: business accounts (identity + hosted agent keys), roles, org profile, catalog, directory, tenant isolation. */
class BusinessCatalogIT extends AbstractIT {
    @Autowired ConnectRepositories.PlatformAdmins platformAdmins;
    @Autowired BusinessAccountService businessService;
    @Autowired UserRepository users;
    @Autowired JdbcTemplate jdbc;

    Session superAdmin() throws Exception {
        Session s = signUp();
        platformAdmins.save(new PlatformAdmin(s.userId(), PlatformRole.SUPER_ADMIN, null, Instant.now()));
        return s;
    }

    JsonNode ok(org.springframework.test.web.servlet.ResultActions r) throws Exception {
        var res = r.andReturn();
        assertThat(res.getResponse().getStatus()).as(res.getResponse().getContentAsString()).isEqualTo(200);
        return data(res);
    }

    int code(org.springframework.test.web.servlet.ResultActions r) throws Exception { return r.andReturn().getResponse().getStatus(); }

    Object[] orgWithAdmin(Session platform, String name) throws Exception {
        Session admin = signUp();
        JsonNode org = ok(postJson("/api/v1/admin/organizations", platform, Map.of("name", name, "category", "BUSINESS", "adminPhoneNumber", admin.phone())));
        String orgId = org.get("id").asText();
        JsonNode inv = ok(getAs("/api/v1/connect/invitations", admin));
        ok(postJson("/api/v1/connect/invitations/" + inv.get(0).get("id").asText() + "/accept", admin));
        return new Object[]{orgId, admin};
    }

    Session member(String orgId, Session admin, String role) throws Exception {
        Session s = signUp();
        ok(postJson("/api/v1/connect/orgs/" + orgId + "/invitations", admin, Map.of("phoneNumber", s.phone(), "role", role)));
        String inv = ok(getAs("/api/v1/connect/invitations", s)).get(0).get("id").asText();
        ok(postJson("/api/v1/connect/invitations/" + inv + "/accept", s));
        return s;
    }

    static String handle() { return "shop" + UUID.randomUUID().toString().substring(0, 8); }

    @Test
    void businessAccountLifecycle_keysAreUsableByTheMobileProtocol_andDirectoryShowsOnlyVerified() throws Exception {
        Session platform = superAdmin();
        Object[] o = orgWithAdmin(platform, "Fashion Hub " + UUID.randomUUID().toString().substring(0, 6));
        String orgId = (String) o[0];
        Session admin = (Session) o[1];
        String h = handle();

        // invalid / reserved handles
        assertThat(code(postJson("/api/v1/connect/orgs/" + orgId + "/business-accounts", admin, Map.of("handle", "x", "displayName", "X")))).isEqualTo(400);
        assertThat(code(postJson("/api/v1/connect/orgs/" + orgId + "/business-accounts", admin, Map.of("handle", "support", "displayName", "X")))).isEqualTo(400);
        assertThat(code(postJson("/api/v1/connect/orgs/" + orgId + "/business-accounts", admin, Map.of("handle", "exiwave-shop", "displayName", "X")))).isEqualTo(400);

        JsonNode b = ok(postJson("/api/v1/connect/orgs/" + orgId + "/business-accounts", admin, Map.of("handle", "@" + h.toUpperCase(), "displayName", "Fashion Hub Bazaar", "about", "Clothes")));
        assertThat(b.get("handle").asText()).isEqualTo(h);
        assertThat(b.get("status").asText()).isEqualTo("ACTIVE");
        assertThat(b.get("verified").asBoolean()).isFalse();
        assertThat(b.get("keyVersion").asInt()).isEqualTo(1);
        assertThat(b.toString()).doesNotContain("secret").doesNotContain("ikBox");
        String businessId = b.get("id").asText();
        UUID bizUser = UUID.fromString(b.get("userId").asText());
        assertThat(users.findById(bizUser).orElseThrow().isBusiness()).isTrue();
        // handle is unique, case-insensitively
        assertThat(code(postJson("/api/v1/connect/orgs/" + orgId + "/business-accounts", admin, Map.of("handle", h, "displayName", "Dup")))).isEqualTo(409);

        // private keys are stored encrypted, never in clear
        String enc = jdbc.queryForObject("select secrets_enc from business_agent_key where business_account_id = ?::uuid", String.class, businessId);
        assertThat(enc).startsWith("v1:").doesNotContain("ikBox");

        // A customer (not a contact) can fetch the business's key bundle — the business policy accepts messages from everyone ...
        Session customer = signUp();
        JsonNode bundles = ok(getAs("/api/v1/messages/keys/" + bizUser, customer));
        assertThat(bundles.get("devices")).hasSize(1);
        JsonNode dev = bundles.get("devices").get(0);
        // ... and a message sealed exactly like the mobile client does opens with the agent's stored keys.
        X3dh.Bundle bundle = X3dh.Bundle.parse(dev.get("deviceId").asText(), dev.get("identityKey").asText(), dev.get("signedPrekey").asText(),
                dev.path("oneTimePrekey").isTextual() ? dev.get("oneTimePrekey").asText() : null, dev.get("keyVersion").asInt());
        byte[] custSk = Nacl.random(32);
        String sealed = X3dh.seal(new X3dh.SenderIdentity(custSk, Nacl.boxPublic(custSk)), bundle, "{\"text\":\"Hi\"}");
        AgentKeyMaterial km = businessService.keyMaterial(UUID.fromString(businessId), 1);
        assertThat(X3dh.open(new X3dh.ReceiverKeys(km.ikBoxSecret(), kv -> kv == 1 ? km.spkSecret() : null), sealed)).isEqualTo("{\"text\":\"Hi\"}");

        // nobody can call a business
        // (calls go through the same policy engine: callBase = NOBODY)
        JsonNode policy = jdbc.queryForObject("select call_base, message_base from communication_policy where user_id = ?::uuid",
                (rs, i) -> json.createObjectNode().put("call", rs.getString(1)).put("msg", rs.getString(2)), bizUser.toString());
        assertThat(policy.get("call").asText()).isEqualTo("NOBODY");
        assertThat(policy.get("msg").asText()).isEqualTo("EVERYONE");

        // key rotation: new version published, previous version still opens in-flight messages
        JsonNode rotated = ok(postJson("/api/v1/connect/orgs/" + orgId + "/business-accounts/" + businessId + "/rotate-keys", admin));
        assertThat(rotated.get("keyVersion").asInt()).isEqualTo(2);
        AgentKeyMaterial old = businessService.keyMaterial(UUID.fromString(businessId), 1);
        assertThat(X3dh.open(new X3dh.ReceiverKeys(old.ikBoxSecret(), kv -> kv == 1 ? old.spkSecret() : null), sealed)).isEqualTo("{\"text\":\"Hi\"}");
        JsonNode dev2 = ok(getAs("/api/v1/messages/keys/" + bizUser, customer)).get("devices").get(0);
        assertThat(dev2.get("keyVersion").asInt()).isEqualTo(2);
        assertThat(dev2.get("identityKey").asText()).isEqualTo(dev.get("identityKey").asText());   // identity is stable
        assertThat(dev2.get("signedPrekey").asText()).isNotEqualTo(dev.get("signedPrekey").asText());

        // directory: unverified businesses are not listed
        assertThat(ok(getAs("/api/v1/businesses?q=" + h, customer)).get("items")).isEmpty();
        assertThat(code(getAs("/api/v1/businesses/" + h, customer))).isEqualTo(404);
        // only platform admins verify
        assertThat(code(postJson("/api/v1/admin/business-accounts/" + businessId + "/verify", admin, Map.of("verified", true)))).isEqualTo(403);
        ok(postJson("/api/v1/admin/business-accounts/" + businessId + "/verify", platform, Map.of("verified", true)));
        JsonNode found = ok(getAs("/api/v1/businesses?q=" + h, customer)).get("items");
        assertThat(found).hasSize(1);
        assertThat(found.get(0).get("userId").asText()).isEqualTo(bizUser.toString());
        assertThat(ok(getAs("/api/v1/businesses/@" + h, customer)).get("displayName").asText()).isEqualTo("Fashion Hub Bazaar");

        // pausing hides it; renaming removes the verified badge
        ok(patchJson("/api/v1/connect/orgs/" + orgId + "/business-accounts/" + businessId, admin, Map.of("status", "PAUSED")));
        assertThat(code(getAs("/api/v1/businesses/" + h, customer))).isEqualTo(404);
        JsonNode renamed = ok(patchJson("/api/v1/connect/orgs/" + orgId + "/business-accounts/" + businessId, admin, Map.of("status", "ACTIVE", "displayName", "Fashion Hub Bazaar Official")));
        assertThat(renamed.get("verified").asBoolean()).isFalse();
        // an org cannot suspend itself or lift a platform suspension
        assertThat(code(patchJson("/api/v1/connect/orgs/" + orgId + "/business-accounts/" + businessId, admin, Map.of("status", "SUSPENDED")))).isEqualTo(403);
        ok(postJson("/api/v1/admin/business-accounts/" + businessId + "/suspend", platform));
        assertThat(code(patchJson("/api/v1/connect/orgs/" + orgId + "/business-accounts/" + businessId, admin, Map.of("status", "ACTIVE")))).isEqualTo(403);

        // the business user cannot be found by phone-style lookups and has no sign-in path
        assertThat(users.findById(bizUser).orElseThrow().getPhoneHash()).startsWith("b:");

        // audit trail
        List<String> actions = new ArrayList<>();
        ok(getAs("/api/v1/connect/orgs/" + orgId + "/audit?size=100", admin)).get("items").forEach(a -> actions.add(a.get("action").asText()));
        assertThat(actions).contains("BUSINESS_ACCOUNT_CREATED", "BUSINESS_ACCOUNT_KEYS_ROTATED", "BUSINESS_ACCOUNT_VERIFIED", "BUSINESS_ACCOUNT_UPDATED", "BUSINESS_ACCOUNT_SUSPENDED");
    }

    @Test
    void rolesArePermissionScoped_andOwnerRoleIsGuarded() throws Exception {
        Session platform = superAdmin();
        Object[] o = orgWithAdmin(platform, "Roles Co " + UUID.randomUUID().toString().substring(0, 6));
        String orgId = (String) o[0];
        Session admin = (Session) o[1];

        // an ORG_ADMIN cannot hand out the owner role; a platform super admin can
        Session ownerToBe = signUp();
        assertThat(code(postJson("/api/v1/connect/orgs/" + orgId + "/invitations", admin, Map.of("phoneNumber", ownerToBe.phone(), "role", "ORG_OWNER")))).isEqualTo(403);
        ok(postJson("/api/v1/admin/organizations/" + orgId + "/admins", platform, Map.of("phoneNumber", ownerToBe.phone(), "role", "ORG_OWNER")));
        ok(postJson("/api/v1/connect/invitations/" + ok(getAs("/api/v1/connect/invitations", ownerToBe)).get(0).get("id").asText() + "/accept", ownerToBe));
        // admin cannot demote / remove the owner; the owner can change the admin
        assertThat(code(patchJson("/api/v1/connect/orgs/" + orgId + "/members/" + ownerToBe.userId(), admin, Map.of("role", "VIEWER")))).isEqualTo(403);
        assertThat(code(deleteAs("/api/v1/connect/orgs/" + orgId + "/members/" + ownerToBe.userId(), admin))).isEqualTo(403);

        Session publisher = member(orgId, admin, "PUBLISHER");
        Session integ = member(orgId, admin, "INTEGRATION_ADMIN");
        Session support = member(orgId, admin, "SUPPORT_AGENT");
        Session auditor = member(orgId, admin, "AUDITOR");

        // business accounts / catalog management need ORG_MANAGE / SERVICE_MANAGE
        for (Session s : List.of(publisher, integ, support, auditor)) {
            assertThat(code(postJson("/api/v1/connect/orgs/" + orgId + "/business-accounts", s, Map.of("handle", handle(), "displayName", "X")))).isEqualTo(403);
            assertThat(code(postJson("/api/v1/connect/orgs/" + orgId + "/catalog/items", s, Map.of("type", "SERVICE", "name", "X")))).isEqualTo(403);
            ok(getAs("/api/v1/connect/orgs/" + orgId + "/business-accounts", s));
            ok(getAs("/api/v1/connect/orgs/" + orgId + "/catalog/items", s));
        }
        // permissions per role, as served to the console
        Map<String, Set<String>> perms = new HashMap<>();
        for (Session s : List.of(publisher, integ, support, auditor)) {
            JsonNode m = ok(getAs("/api/v1/connect/me", s)).get("memberships").get(0);
            Set<String> p = new HashSet<>();
            m.get("permissions").forEach(x -> p.add(x.asText()));
            perms.put(m.get("role").asText(), p);
        }
        assertThat(perms.get("PUBLISHER")).contains("WORKFLOW_PUBLISH").doesNotContain("WORKFLOW_EDIT", "CONNECTOR_MANAGE");
        assertThat(perms.get("INTEGRATION_ADMIN")).contains("CONNECTOR_MANAGE", "APIKEY_MANAGE").doesNotContain("WORKFLOW_PUBLISH", "WORKFLOW_EDIT");
        assertThat(perms.get("SUPPORT_AGENT")).contains("TASK_MANAGE").doesNotContain("WORKFLOW_EDIT", "CONNECTOR_MANAGE");
        assertThat(perms.get("AUDITOR")).contains("AUDIT_VIEW").doesNotContain("TASK_MANAGE", "WORKFLOW_EDIT");
        // auditor can read the audit log; support agent cannot
        ok(getAs("/api/v1/connect/orgs/" + orgId + "/audit", auditor));
        assertThat(code(getAs("/api/v1/connect/orgs/" + orgId + "/audit", support))).isEqualTo(403);
    }

    @Test
    void catalogValidatesLinks_andIsTenantIsolated() throws Exception {
        Session platform = superAdmin();
        Object[] a = orgWithAdmin(platform, "Retail A " + UUID.randomUUID().toString().substring(0, 6));
        Object[] b = orgWithAdmin(platform, "Retail B " + UUID.randomUUID().toString().substring(0, 6));
        String orgA = (String) a[0], orgB = (String) b[0];
        Session adminA = (Session) a[1], adminB = (Session) b[1];
        String items = "/api/v1/connect/orgs/" + orgA + "/catalog/items";

        // links need an allow-listed https domain
        Map<String, Object> shirt = new LinkedHashMap<>(Map.of("type", "PRODUCT", "name", "Linen Shirt", "category", "Men", "priceMinor", 149900, "currency", "INR",
                "externalId", "SKU-1", "actionType", "OPEN_URL", "url", "https://shop.fashionhub.example/p/sku-1"));
        assertThat(code(postJson(items, adminA, shirt))).isEqualTo(400);
        // invalid domains are refused
        assertThat(code(patchJson("/api/v1/connect/orgs/" + orgA, adminA, Map.of("profile", Map.of("allowedLinkDomains", List.of("localhost")))))).isEqualTo(400);
        assertThat(code(patchJson("/api/v1/connect/orgs/" + orgA, adminA, Map.of("profile", Map.of("allowedLinkDomains", List.of("10.0.0.1")))))).isEqualTo(400);
        JsonNode org = ok(patchJson("/api/v1/connect/orgs/" + orgA, adminA, Map.of("profile", Map.of("industry", "RETAIL",
                "allowedLinkDomains", List.of("https://FashionHub.example/", "fashionhub.example"), "website", "https://www.fashionhub.example", "contactPhone", "+919876543210"))));
        assertThat(org.get("profile").get("allowedLinkDomains")).hasSize(1);
        assertThat(org.get("profile").get("allowedLinkDomains").get(0).asText()).isEqualTo("fashionhub.example");
        assertThat(org.get("profile").get("industry").asText()).isEqualTo("RETAIL");

        JsonNode created = ok(postJson(items, adminA, shirt));
        assertThat(created.get("status").asText()).isEqualTo("DRAFT");
        assertThat(created.get("priceMinor").asLong()).isEqualTo(149900);
        String itemId = created.get("id").asText();

        for (String bad : List.of("javascript:alert(1)", "http://shop.fashionhub.example/x", "https://evil.example/x", "https://user:pw@shop.fashionhub.example/",
                "data:text/html,hi", "https://fashionhub.example.evil.com/", "https://shop.fashionhub.example:8443/")) {
            Map<String, Object> m = new LinkedHashMap<>(shirt);
            m.put("url", bad);
            m.put("externalId", "SKU-" + UUID.randomUUID());
            assertThat(code(postJson(items, adminA, m))).as(bad).isEqualTo(400);
        }
        // price and currency go together; duplicate external ids are refused
        Map<String, Object> noCurrency = new LinkedHashMap<>(shirt);
        noCurrency.remove("currency");
        noCurrency.put("externalId", "SKU-2");
        assertThat(code(postJson(items, adminA, noCurrency))).isEqualTo(400);
        assertThat(code(postJson(items, adminA, shirt))).isEqualTo(409);

        // update with optimistic version + publish
        Map<String, Object> pub = new LinkedHashMap<>(shirt);
        pub.put("status", "PUBLISHED");
        pub.put("expectedVersion", 99);
        assertThat(code(putJson(items + "/" + itemId, adminA, pub))).isEqualTo(409);
        pub.put("expectedVersion", created.get("version").asLong());
        assertThat(ok(putJson(items + "/" + itemId, adminA, pub)).get("status").asText()).isEqualTo("PUBLISHED");

        // filters + paging
        ok(postJson(items, adminA, Map.of("type", "SUPPORT", "name", "Contact Support", "category", "Help")));
        assertThat(ok(getAs(items + "?type=PRODUCT", adminA)).get("items")).hasSize(1);
        assertThat(ok(getAs(items + "?q=linen", adminA)).get("items")).hasSize(1);
        JsonNode page = ok(getAs(items + "?size=1", adminA));
        assertThat(page.get("items")).hasSize(1);
        assertThat(page.get("totalItems").asLong()).isEqualTo(2);

        // org B can't see or touch org A's catalog or business accounts
        assertThat(code(getAs(items, adminB))).isEqualTo(404);
        assertThat(code(getAs(items + "/" + itemId, adminB))).isEqualTo(404);
        assertThat(code(getAs("/api/v1/connect/orgs/" + orgB + "/catalog/items/" + itemId, adminB))).isEqualTo(404);
        assertThat(code(putJson("/api/v1/connect/orgs/" + orgB + "/catalog/items/" + itemId, adminB, shirt))).isEqualTo(404);
        assertThat(code(deleteAs("/api/v1/connect/orgs/" + orgB + "/catalog/items/" + itemId, adminB))).isEqualTo(404);
        String bizA = ok(postJson("/api/v1/connect/orgs/" + orgA + "/business-accounts", adminA, Map.of("handle", handle(), "displayName", "A"))).get("id").asText();
        assertThat(code(getAs("/api/v1/connect/orgs/" + orgB + "/business-accounts/" + bizA, adminB))).isEqualTo(404);
        assertThat(code(patchJson("/api/v1/connect/orgs/" + orgB + "/business-accounts/" + bizA, adminB, Map.of("displayName", "Hijack")))).isEqualTo(404);
        assertThat(code(postJson("/api/v1/connect/orgs/" + orgB + "/business-accounts/" + bizA + "/rotate-keys", adminB))).isEqualTo(404);
        assertThat(ok(getAs("/api/v1/connect/orgs/" + orgB + "/business-accounts", adminB))).isEmpty();
        // a catalog item cannot reference another org's workflow
        Map<String, Object> wf = new LinkedHashMap<>(Map.of("type", "WORKFLOW", "name", "Start", "actionType", "START_WORKFLOW"));
        String wfB = ok(postJson("/api/v1/connect/orgs/" + orgB + "/workflows", adminB, Map.of("name", "B flow"))).get("workflow").get("id").asText();
        wf.put("workflowId", wfB);
        assertThat(code(postJson(items, adminA, wf))).isEqualTo(404);

        ok(deleteAs(items + "/" + itemId, adminA));
        assertThat(code(getAs(items + "/" + itemId, adminA))).isEqualTo(404);
    }
}
