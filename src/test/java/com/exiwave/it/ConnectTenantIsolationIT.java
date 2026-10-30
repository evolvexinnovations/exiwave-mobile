package com.exiwave.it;

import com.exiwave.connect.domain.ConnectEnums.PlatformRole;
import com.exiwave.connect.domain.ConnectRepositories;
import com.exiwave.connect.domain.PlatformAdmin;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;

import java.time.Instant;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

/** E2E-4: an administrator (or API key) of organization A can't see or touch anything of organization B in the M1–M7 features. */
class ConnectTenantIsolationIT extends AbstractIT {
    @Autowired ConnectRepositories.PlatformAdmins platformAdmins;

    JsonNode ok(org.springframework.test.web.servlet.ResultActions r) throws Exception {
        var res = r.andReturn();
        assertThat(res.getResponse().getStatus()).as(res.getResponse().getContentAsString()).isEqualTo(200);
        return data(res);
    }
    int code(org.springframework.test.web.servlet.ResultActions r) throws Exception { return r.andReturn().getResponse().getStatus(); }

    String[] org(Session platform, String name) throws Exception {
        Session admin = signUp();
        String id = ok(postJson("/api/v1/admin/organizations", platform, Map.of("name", name + " " + UUID.randomUUID().toString().substring(0, 5), "category", "BUSINESS", "adminPhoneNumber", admin.phone()))).get("id").asText();
        ok(postJson("/api/v1/connect/invitations/" + ok(getAs("/api/v1/connect/invitations", admin)).get(0).get("id").asText() + "/accept", admin));
        sessions.put(id, admin);
        return new String[]{id, "/api/v1/connect/orgs/" + id};
    }
    final Map<String, Session> sessions = new HashMap<>();

    @Test
    void organizationsCannotReachEachOthersBusinessData() throws Exception {
        Session platform = signUp();
        platformAdmins.save(new PlatformAdmin(platform.userId(), PlatformRole.SUPER_ADMIN, null, Instant.now()));
        String[] a = org(platform, "Org A"), b = org(platform, "Org B");
        Session adminA = sessions.get(a[0]), adminB = sessions.get(b[0]);
        String bBiz = ok(postJson(b[1] + "/business-accounts", adminB, Map.of("handle", "iso" + UUID.randomUUID().toString().substring(0, 6), "displayName", "B Shop"))).get("id").asText();
        String bItem = ok(postJson(b[1] + "/catalog/items", adminB, Map.of("type", "PRODUCT", "name", "B item", "status", "PUBLISHED"))).get("id").asText();
        String bConn = ok(postJson(b[1] + "/connectors", adminB, Map.of("name", "B sandbox", "type", "SANDBOX"))).get("id").asText();
        String bSource = ok(postJson(b[1] + "/catalog/sources", adminB, Map.of("name", "B feed", "connectorId", bConn, "mapping", Map.of("externalId", "id", "name", "n")))).get("id").asText();
        String bWf = ok(postJson(b[1] + "/workflows", adminB, Map.of("name", "B chat", "definition", Map.of("nodes", List.of(
                Map.of("id", "g", "type", "TRIGGER_GREETING", "label", "g", "position", Map.of("x", 0, "y", 0), "config", Map.of("businessAccountId", bBiz)),
                Map.of("id", "t", "type", "SEND_TEXT", "label", "t", "position", Map.of("x", 0, "y", 0), "config", Map.of("text", "hi"))),
                "edges", List.of(Map.of("id", "e", "source", "g", "target", "t", "sourceHandle", "out")))))).get("workflow").get("id").asText();
        ok(postJson(b[1] + "/workflows/" + bWf + "/publish", adminB, Map.of()));
        String bVersion = ok(getAs(b[1] + "/workflows/" + bWf + "/versions", adminB)).get(0).get("id").asText();

        // A's administrator, through B's org path: nothing (404 / 403)
        for (String path : List.of(b[1] + "/conversations", b[1] + "/conversations/counts", b[1] + "/alerts", b[1] + "/customer-links", b[1] + "/catalog/sources",
                b[1] + "/catalog/items", b[1] + "/business-accounts", b[1] + "/workflows/" + bWf))
            assertThat(code(getAs(path, adminA))).as(path).isIn(403, 404);
        assertThat(code(postJson(b[1] + "/customer-links/codes", adminA, Map.of("businessAccountId", bBiz, "customerRef", "X1")))).isIn(403, 404);
        assertThat(code(postJson(b[1] + "/catalog/sources/" + bSource + "/sync", adminA))).isIn(403, 404);
        assertThat(code(postJson(b[1] + "/workflows/" + bWf + "/versions/" + bVersion + "/rollback", adminA))).isIn(403, 404);

        // …and through A's own org path with B's ids: not found
        assertThat(code(getAs(a[1] + "/catalog/items/" + bItem, adminA))).isEqualTo(404);
        assertThat(code(postJson(a[1] + "/customer-links/codes", adminA, Map.of("businessAccountId", bBiz, "customerRef", "X1")))).isEqualTo(404);
        assertThat(code(postJson(a[1] + "/catalog/sources", adminA, Map.of("name", "steal", "connectorId", bConn, "mapping", Map.of("externalId", "id", "name", "n"))))).isEqualTo(404);
        assertThat(code(postJson(a[1] + "/catalog/sources/" + bSource + "/preview", adminA))).isEqualTo(404);
        JsonNode v = ok(postJson(a[1] + "/workflows", adminA, Map.of("name", "uses B's business", "definition", Map.of("nodes", List.of(
                Map.of("id", "g", "type", "TRIGGER_GREETING", "label", "g", "position", Map.of("x", 0, "y", 0), "config", Map.of("businessAccountId", bBiz))), "edges", List.of())))).get("validation");
        assertThat(v.toString()).contains("business account does not exist");

        // A's API key can't issue codes for, or read alerts of, B
        String keyA = ok(postJson(a[1] + "/api-keys", adminA, Map.of("name", "a"))).get("apiKey").asText();
        assertThat(mvc.perform(post("/api/v1/public/connect/customer-links/codes").header("X-ExiWave-Key", keyA).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("businessAccountId", bBiz, "customerRef", "X1")))).andReturn().getResponse().getStatus()).isEqualTo(404);
        assertThat(mvc.perform(get("/api/v1/public/connect/alerts/" + UUID.randomUUID()).header("X-ExiWave-Key", keyA)).andReturn().getResponse().getStatus()).isEqualTo(404);
    }
}
