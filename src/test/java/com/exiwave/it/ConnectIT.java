package com.exiwave.it;

import com.exiwave.connect.domain.ConnectEnums.PlatformRole;
import com.exiwave.connect.domain.ConnectRepositories;
import com.exiwave.connect.domain.PlatformAdmin;
import com.exiwave.common.crypto.Hashing;
import com.fasterxml.jackson.databind.JsonNode;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;

import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

/**
 * End-to-end journeys for ExiWave Connect + Admin Console against real PostgreSQL + Redis, with the
 * real execution engine (polling every 200 ms in the test profile) and a real local HTTP server.
 */
class ConnectIT extends AbstractIT {
    @Autowired ConnectRepositories.PlatformAdmins platformAdmins;

    static HttpServer server;
    static final AtomicInteger flaky = new AtomicInteger();
    static final List<String> idemKeys = new CopyOnWriteArrayList<>();

    @BeforeAll
    static void startServer() throws Exception {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/ok", ex -> reply(ex, 200, "{\"status\":\"VERIFIED\",\"score\":82}"));
        server.createContext("/flaky", ex -> {
            idemKeys.add(ex.getRequestHeaders().getFirst("Idempotency-Key"));
            if (flaky.incrementAndGet() % 2 == 1) reply(ex, 503, "{\"error\":\"busy\"}"); else reply(ex, 200, "{\"ok\":true}");
        });
        server.createContext("/down", ex -> reply(ex, 500, "{\"error\":\"down\"}"));
        server.createContext("/secure", ex -> {
            boolean ok = "Bearer s3cret".equals(ex.getRequestHeaders().getFirst("Authorization"));
            reply(ex, ok ? 200 : 401, ok ? "{\"ok\":true}" : "{\"error\":\"auth\"}");
        });
        server.start();
    }

    @AfterAll
    static void stopServer() { if (server != null) server.stop(0); }

    static void reply(com.sun.net.httpserver.HttpExchange ex, int code, String body) throws java.io.IOException {
        byte[] b = body.getBytes(StandardCharsets.UTF_8);
        ex.getResponseHeaders().add("Content-Type", "application/json");
        ex.sendResponseHeaders(code, b.length);
        ex.getResponseBody().write(b);
        ex.close();
    }

    String base() { return "http://127.0.0.1:" + server.getAddress().getPort(); }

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

    /** Creates an org via the Admin Console and returns [orgId, orgAdminSession]. */
    Object[] orgWithAdmin(Session platform, String name) throws Exception {
        Session admin = signUp();
        JsonNode org = ok(postJson("/api/v1/admin/organizations", platform, Map.of("name", name, "category", "GOVERNMENT", "adminPhoneNumber", admin.phone())));
        String orgId = org.get("id").asText();
        JsonNode inv = ok(getAs("/api/v1/connect/invitations", admin));
        assertThat(inv).hasSize(1);
        ok(postJson("/api/v1/connect/invitations/" + inv.get(0).get("id").asText() + "/accept", admin));
        return new Object[]{orgId, admin};
    }

    JsonNode waitFor(Session s, String orgId, String executionId) {
        JsonNode[] out = new JsonNode[1];
        await().atMost(Duration.ofSeconds(30)).pollInterval(Duration.ofMillis(200)).until(() -> {
            out[0] = data(getAs("/api/v1/connect/orgs/" + orgId + "/executions/" + executionId, s).andReturn());
            String st = out[0].get("execution").get("status").asText();
            return !st.equals("QUEUED") && !st.equals("RUNNING");
        });
        return out[0];
    }

    static Map<String, Object> node(String id, String type, Map<String, Object> config) {
        Map<String, Object> n = new LinkedHashMap<>();
        n.put("id", id); n.put("type", type); n.put("label", id); n.put("position", Map.of("x", 0, "y", 0)); n.put("config", config);
        return n;
    }

    static Map<String, Object> edge(String from, String to, String port) {
        Map<String, Object> e = new LinkedHashMap<>();
        e.put("id", from + "-" + to); e.put("source", from); e.put("target", to);
        if (port != null) e.put("sourceHandle", port);
        return e;
    }

    // ------------------------------------------------------------------ Journey A
    @Test
    void journeyA_organizationAdministration() throws Exception {
        Session platform = superAdmin();
        Object[] o = orgWithAdmin(platform, "Municipal Corp " + UUID.randomUUID().toString().substring(0, 6));
        String orgId = (String) o[0];
        Session orgAdmin = (Session) o[1];

        JsonNode me = ok(getAs("/api/v1/connect/me", orgAdmin));
        assertThat(me.get("memberships").get(0).get("role").asText()).isEqualTo("ORG_ADMIN");

        // org admin configures settings
        JsonNode updated = ok(patchJson("/api/v1/connect/orgs/" + orgId, orgAdmin, Map.of("description", "Water & sanitation", "settings",
                Map.of("timezone", "Asia/Kolkata", "supportEmail", "help@example.org"))));
        assertThat(updated.get("settings").get("timezone").asText()).isEqualTo("Asia/Kolkata");
        patchJson("/api/v1/connect/orgs/" + orgId, orgAdmin, Map.of("settings", Map.of("timezone", "Mars/Base"))).andExpect(status(400));

        // invite a builder; a builder cannot manage members or publish
        Session builder = signUp();
        ok(postJson("/api/v1/connect/orgs/" + orgId + "/invitations", orgAdmin, Map.of("phoneNumber", builder.phone(), "role", "BUILDER")));
        String inv = ok(getAs("/api/v1/connect/invitations", builder)).get(0).get("id").asText();
        // someone else cannot accept that invitation
        Session stranger = signUp();
        postJson("/api/v1/connect/invitations/" + inv + "/accept", stranger).andExpect(status(404));
        ok(postJson("/api/v1/connect/invitations/" + inv + "/accept", builder));
        postJson("/api/v1/connect/orgs/" + orgId + "/invitations", builder, Map.of("phoneNumber", "+919811122233", "role", "ORG_ADMIN")).andExpect(status(403));

        // unauthorized users are prevented from accessing the organization
        getAs("/api/v1/connect/orgs/" + orgId, stranger).andExpect(status(404));
        getAs("/api/v1/admin/organizations", orgAdmin).andExpect(status(403));

        // the last admin cannot be removed / demoted
        patchJson("/api/v1/connect/orgs/" + orgId + "/members/" + orgAdmin.userId(), orgAdmin, Map.of("role", "VIEWER")).andExpect(status(422));

        // suspension makes the org read-only for members; reactivation restores
        ok(postJson("/api/v1/admin/organizations/" + orgId + "/status", platform, Map.of("status", "SUSPENDED", "reason", "audit")));
        ok(getAs("/api/v1/connect/orgs/" + orgId + "/workflows", orgAdmin));
        postJson("/api/v1/connect/orgs/" + orgId + "/workflows", orgAdmin, Map.of("name", "x")).andExpect(status(409));
        ok(postJson("/api/v1/admin/organizations/" + orgId + "/status", platform, Map.of("status", "ACTIVE")));

        // audit trail records the organization changes
        JsonNode audit = ok(getAs("/api/v1/connect/orgs/" + orgId + "/audit?size=100", orgAdmin));
        List<String> actions = new ArrayList<>();
        audit.get("items").forEach(a -> actions.add(a.get("action").asText()));
        assertThat(actions).contains("ORG_CREATED", "ORG_MEMBER_INVITED", "ORG_MEMBER_JOINED", "ORG_UPDATED", "ORG_STATUS_CHANGED");
    }

    // ------------------------------------------------------------------ Journey B
    @Test
    void journeyB_workflowLifecycle_formSubmissionToApproval() throws Exception {
        Session platform = superAdmin();
        Object[] o = orgWithAdmin(platform, "Revenue Dept " + UUID.randomUUID().toString().substring(0, 6));
        String orgId = (String) o[0];
        Session admin = (Session) o[1];
        String p = "/api/v1/connect/orgs/" + orgId;

        String conn = ok(postJson(p + "/connectors", admin, Map.of("name", "Records API", "type", "HTTP_API", "baseUrl", base()))).get("id").asText();
        JsonNode test = ok(postJson(p + "/connectors/" + conn + "/test", admin));
        assertThat(test.get("ok").asBoolean()).isTrue();
        assertThat(ok(getAs(p + "/connectors/" + conn, admin)).get("status").asText()).isEqualTo("CONNECTED");

        String svc = ok(postJson(p + "/services", admin, Map.of("name", "Income Certificate", "category", "CERTIFICATES",
                "fields", List.of(Map.of("name", "fullName", "label", "Full name", "type", "TEXT", "required", true),
                        Map.of("name", "income", "label", "Annual income", "type", "NUMBER", "required", true))))).get("id").asText();
        // not operational yet → cannot be activated
        postJson(p + "/services/" + svc + "/activate", admin).andExpect(status(422));

        Map<String, Object> def = Map.of("nodes", List.of(
                node("t", "TRIGGER_FORM", Map.of("serviceId", svc)),
                node("v", "VALIDATE", Map.of("rules", List.of(Map.of("field", "input.fullName", "required", true)))),
                node("api", "CALL_API", Map.of("connectorId", conn, "method", "GET", "path", "/ok")),
                node("c", "CONDITION", Map.of("conditions", List.of(Map.of("field", "input.income", "op", "LT", "value", 250000)), "match", "ALL")),
                node("n", "SEND_NOTIFICATION", Map.of("recipient", "{{request.applicantId}}", "title", "Approved", "message", "Ref {{request.reference}} score {{nodes.api.output.body.score}}")),
                node("u", "UPDATE_RECORD", Map.of("status", "APPROVED", "note", "auto")),
                node("r", "CREATE_REVIEW_TASK", Map.of("title", "Review {{request.reference}}"))),
                "edges", List.of(edge("t", "v", null), edge("v", "api", "valid"), edge("api", "c", null), edge("c", "n", "true"), edge("n", "u", null), edge("c", "r", "false")));
        JsonNode wf = ok(postJson(p + "/workflows", admin, Map.of("name", "Income certificate", "definition", def)));
        String wid = wf.get("workflow").get("id").asText();
        assertThat(wf.get("validation").get("valid").asBoolean()).isTrue();

        // drafts never run: "Run" requires a published version
        postJson(p + "/workflows/" + wid + "/runs", admin, Map.of("input", Map.of())).andExpect(status(409));

        // test run = dry run of the draft
        String testId = ok(postJson(p + "/workflows/" + wid + "/test", admin, Map.of("input", Map.of("fullName", "A", "income", 100)))).get("id").asText();
        JsonNode t = waitFor(admin, orgId, testId);
        assertThat(t.get("execution").get("status").asText()).isEqualTo("SUCCEEDED");
        assertThat(t.get("execution").get("testRun").asBoolean()).isTrue();

        JsonNode pub = ok(postJson(p + "/workflows/" + wid + "/publish", admin, Map.of("notes", "v1")));
        assertThat(pub.get("workflow").get("status").asText()).isEqualTo("PUBLISHED");
        assertThat(pub.get("workflow").get("currentVersionNo").asInt()).isEqualTo(1);
        JsonNode service = ok(postJson(p + "/services/" + svc + "/activate", admin));
        assertThat(service.get("integration").asText()).isEqualTo("OPERATIONAL");

        // a citizen submits the form → workflow runs the published version
        Session citizen = signUp();
        postJson("/api/v1/connect/public-services/" + svc + "/requests", citizen, Map.of("data", Map.of("fullName", "Ravi"))).andExpect(status(400));
        JsonNode req = ok(postJson("/api/v1/connect/public-services/" + svc + "/requests", citizen, Map.of("data", Map.of("fullName", "Ravi", "income", "120000"))));
        String reqId = req.get("id").asText();
        await().atMost(Duration.ofSeconds(30)).until(() -> data(getAs("/api/v1/connect/my-requests/" + reqId, citizen).andReturn()).get("status").asText().equals("APPROVED"));
        JsonNode inbox = ok(getAs("/api/v1/connect/inbox", citizen));
        assertThat(inbox.get("items").get(0).get("body").asText()).isEqualTo("Ref " + req.get("reference").asText() + " score 82");

        // execution + node-level history is persisted and inspectable
        JsonNode list = ok(getAs(p + "/executions?workflowId=" + wid, admin));
        assertThat(list.get("items")).hasSize(1);
        JsonNode detail = ok(getAs(p + "/executions/" + list.get("items").get(0).get("id").asText(), admin));
        assertThat(detail.get("execution").get("status").asText()).isEqualTo("SUCCEEDED");
        assertThat(detail.get("execution").get("versionNo").asInt()).isEqualTo(1);
        List<String> ran = new ArrayList<>();
        detail.get("nodes").forEach(n -> ran.add(n.get("nodeId").asText() + ":" + n.get("port").asText()));
        assertThat(ran).containsExactly("t:out", "v:valid", "api:out", "c:true", "n:out", "u:out");

        // editing the draft does not change what runs until re-published; versions are listed
        ok(putJson(p + "/workflows/" + wid + "/draft", admin, Map.of("definition", def, "name", "Income certificate v2")));
        JsonNode versions = ok(getAs(p + "/workflows/" + wid + "/versions", admin));
        assertThat(versions).hasSize(1);
        assertThat(ok(getAs(p + "/workflows/" + wid, admin)).get("workflow").get("draftDirty").asBoolean()).isTrue();

        // disable stops new runs; duplicate creates an independent draft
        ok(postJson(p + "/workflows/" + wid + "/disable", admin));
        postJson("/api/v1/connect/public-services/" + svc + "/requests", citizen, Map.of("data", Map.of("fullName", "Ravi", "income", "1"))).andExpect(status(503));
        JsonNode dup = ok(postJson(p + "/workflows/" + wid + "/duplicate", admin));
        assertThat(dup.get("workflow").get("status").asText()).isEqualTo("DRAFT");

        // dashboard numbers come from persisted executions
        JsonNode dash = ok(getAs(p + "/dashboard", admin));
        assertThat(dash.get("executions").asLong()).isEqualTo(1);
        assertThat(dash.get("successRate").asDouble()).isEqualTo(100.0);
    }

    @Test
    void validationRejectsLoopsUnknownConnectorsAndDisconnectedNodes() throws Exception {
        Session platform = superAdmin();
        Object[] o = orgWithAdmin(platform, "Validation " + UUID.randomUUID().toString().substring(0, 6));
        String p = "/api/v1/connect/orgs/" + o[0];
        Session admin = (Session) o[1];
        Map<String, Object> def = Map.of("nodes", List.of(
                node("t", "TRIGGER_MANUAL", Map.of()),
                node("a", "TRANSFORM", Map.of("set", Map.of("x", "1"))),
                node("b", "TRANSFORM", Map.of("set", Map.of("y", "2"))),
                node("api", "CALL_API", Map.of("connectorId", UUID.randomUUID().toString(), "method", "GET")),
                node("lonely", "CREATE_REVIEW_TASK", Map.of("title", "x"))),
                "edges", List.of(edge("t", "a", null), edge("a", "b", null), edge("b", "a", null), edge("b", "api", null)));
        String wid = ok(postJson(p + "/workflows", admin, Map.of("name", "bad", "definition", def))).get("workflow").get("id").asText();
        JsonNode v = ok(postJson(p + "/workflows/" + wid + "/validate", admin));
        assertThat(v.get("valid").asBoolean()).isFalse();
        String all = v.get("issues").toString();
        assertThat(all).contains("loop").contains("connector does not exist").contains("not connected to the trigger");
        JsonNode err = body(postJson(p + "/workflows/" + wid + "/publish", admin, Map.of()).andExpect(status(400)).andReturn());
        assertThat(err.get("errorCode").asText()).isEqualTo("VALIDATION_FAILED");
    }

    // ------------------------------------------------------------------ Journey C
    @Test
    void journeyC_unavailableApi_retriedThenRoutedToErrorPath_withoutDuplicateSideEffects() throws Exception {
        Session platform = superAdmin();
        Object[] o = orgWithAdmin(platform, "Transport " + UUID.randomUUID().toString().substring(0, 6));
        String orgId = (String) o[0];
        String p = "/api/v1/connect/orgs/" + orgId;
        Session admin = (Session) o[1];
        String dead = ok(postJson(p + "/connectors", admin, Map.of("name", "Unreachable", "type", "HTTP_API", "baseUrl", "http://127.0.0.1:1"))).get("id").asText();
        String flakyConn = ok(postJson(p + "/connectors", admin, Map.of("name", "Flaky", "type", "HTTP_API", "baseUrl", base()))).get("id").asText();

        Map<String, Object> apiNode = node("api", "CALL_API", Map.of("connectorId", dead, "method", "POST", "path", "/x", "body", "{\"a\":\"{{input.a}}\"}"));
        apiNode.put("retry", Map.of("maxAttempts", 3, "backoffMs", 50));
        Map<String, Object> def = Map.of("nodes", List.of(node("t", "TRIGGER_MANUAL", Map.of()), apiNode,
                        node("tk", "CREATE_SUPPORT_TICKET", Map.of("title", "API down for {{input.a}}")),
                        node("n", "SEND_NOTIFICATION", Map.of("recipient", admin.userId().toString(), "title", "t", "message", "m"))),
                "edges", List.of(edge("t", "api", null), edge("api", "tk", "error"), edge("tk", "n", null)));
        String wid = ok(postJson(p + "/workflows", admin, Map.of("name", "Failure path", "definition", def))).get("workflow").get("id").asText();
        ok(postJson(p + "/workflows/" + wid + "/publish", admin, Map.of()));
        String ex = ok(postJson(p + "/workflows/" + wid + "/runs", admin, Map.of("input", Map.of("a", "z"), "idempotencyKey", "run-1"))).get("id").asText();
        // the same idempotency key does not start a second execution
        assertThat(ok(postJson(p + "/workflows/" + wid + "/runs", admin, Map.of("input", Map.of("a", "z"), "idempotencyKey", "run-1"))).get("id").asText()).isEqualTo(ex);

        JsonNode d = waitFor(admin, orgId, ex);
        assertThat(d.get("execution").get("status").asText()).isEqualTo("SUCCEEDED"); // handled through the error branch
        JsonNode apiRun = d.get("nodes").get(1);
        assertThat(apiRun.get("status").asText()).isEqualTo("FAILED");
        assertThat(apiRun.get("attempts").asInt()).isEqualTo(3);
        assertThat(apiRun.get("output").get("code").asText()).isEqualTo("API_UNAVAILABLE");
        JsonNode tasks = ok(getAs(p + "/tasks?status=OPEN", admin));
        assertThat(tasks.get("items")).hasSize(1);
        assertThat(tasks.get("items").get(0).get("title").asText()).isEqualTo("API down for z");
        JsonNode conn = ok(getAs(p + "/connectors/" + dead, admin));
        assertThat(conn.get("status").asText()).isEqualTo("FAILING");
        assertThat(ok(getAs(p + "/connectors/" + dead + "/calls", admin)).get("items")).hasSize(3);

        // without an error branch the execution fails with an accurate, sanitized message; retry is possible
        Map<String, Object> def2 = Map.of("nodes", List.of(node("t", "TRIGGER_MANUAL", Map.of()), node("api", "CALL_API", Map.of("connectorId", flakyConn, "method", "GET", "path", "/down"))),
                "edges", List.of(edge("t", "api", null)));
        String wid2 = ok(postJson(p + "/workflows", admin, Map.of("name", "No error path", "definition", def2))).get("workflow").get("id").asText();
        ok(postJson(p + "/workflows/" + wid2 + "/publish", admin, Map.of()));
        String ex2 = ok(postJson(p + "/workflows/" + wid2 + "/runs", admin, Map.of())).get("id").asText();
        JsonNode d2 = waitFor(admin, orgId, ex2);
        assertThat(d2.get("execution").get("status").asText()).isEqualTo("FAILED");
        assertThat(d2.get("execution").get("errorMessage").asText()).contains("HTTP 500");
        JsonNode retried = ok(postJson(p + "/executions/" + ex2 + "/retry", admin));
        assertThat(retried.get("retryOf").asText()).isEqualTo(ex2);

        // transient 503 then 200: retried with the SAME idempotency key, single success
        Map<String, Object> flakyNode = node("api", "CALL_API", Map.of("connectorId", flakyConn, "method", "POST", "path", "/flaky", "body", "{}"));
        flakyNode.put("retry", Map.of("maxAttempts", 3, "backoffMs", 10));
        String wid3 = ok(postJson(p + "/workflows", admin, Map.of("name", "Flaky", "definition", Map.of("nodes", List.of(node("t", "TRIGGER_MANUAL", Map.of()), flakyNode),
                "edges", List.of(edge("t", "api", null)))))).get("workflow").get("id").asText();
        ok(postJson(p + "/workflows/" + wid3 + "/publish", admin, Map.of()));
        idemKeys.clear();
        flaky.set(0);
        String ex3 = ok(postJson(p + "/workflows/" + wid3 + "/runs", admin, Map.of())).get("id").asText();
        JsonNode d3 = waitFor(admin, orgId, ex3);
        assertThat(d3.get("execution").get("status").asText()).isEqualTo("SUCCEEDED");
        assertThat(d3.get("nodes").get(1).get("attempts").asInt()).isEqualTo(2);
        assertThat(idemKeys).hasSize(2).allMatch(k -> k.equals(ex3 + ":api"));

        // the platform stays operational
        ok(getAs(p + "/dashboard", admin));
    }

    // ------------------------------------------------------------------ Journey D
    @Test
    void journeyD_crossTenantAccessIsRejectedAndAudited() throws Exception {
        Session platform = superAdmin();
        Object[] a = orgWithAdmin(platform, "Org A " + UUID.randomUUID().toString().substring(0, 6));
        Object[] b = orgWithAdmin(platform, "Org B " + UUID.randomUUID().toString().substring(0, 6));
        String orgA = (String) a[0], orgB = (String) b[0];
        Session adminA = (Session) a[1], adminB = (Session) b[1];
        String pB = "/api/v1/connect/orgs/" + orgB;
        String wB = ok(postJson(pB + "/workflows", adminB, Map.of("name", "B secret flow"))).get("workflow").get("id").asText();
        String cB = ok(postJson(pB + "/connectors", adminB, Map.of("name", "B api", "type", "HTTP_API", "baseUrl", base(), "authType", "BEARER", "secret", "s3cret"))).get("id").asText();
        assertThat(ok(getAs(pB + "/connectors/" + cB, adminB)).toString()).doesNotContain("s3cret");

        // org A admin hits org B's URLs directly
        for (String path : List.of(pB, pB + "/workflows", pB + "/workflows/" + wB, pB + "/connectors", pB + "/executions", pB + "/audit", pB + "/members", pB + "/api-keys"))
            assertThat(body(getAs(path, adminA).andExpect(status(404)).andReturn()).toString()).doesNotContain("B secret flow");
        putJson(pB + "/workflows/" + wB + "/draft", adminA, Map.of("definition", Map.of("nodes", List.of()))).andExpect(status(404));
        postJson(pB + "/workflows/" + wB + "/publish", adminA, Map.of()).andExpect(status(404));
        postJson(pB + "/connectors/" + cB + "/test", adminA).andExpect(status(404));
        // org B ids through org A's URL (IDOR) resolve to nothing
        String pA = "/api/v1/connect/orgs/" + orgA;
        getAs(pA + "/workflows/" + wB, adminA).andExpect(status(404));
        getAs(pA + "/connectors/" + cB, adminA).andExpect(status(404));
        // a workflow in A cannot reference B's connector
        Map<String, Object> def = Map.of("nodes", List.of(node("t", "TRIGGER_MANUAL", Map.of()), node("api", "CALL_API", Map.of("connectorId", cB, "method", "GET"))),
                "edges", List.of(edge("t", "api", null)));
        String wA = ok(postJson(pA + "/workflows", adminA, Map.of("name", "steal", "definition", def))).get("workflow").get("id").asText();
        postJson(pA + "/workflows/" + wA + "/publish", adminA, Map.of()).andExpect(status(400));

        // an API key of A cannot trigger B's workflows
        String keyA = ok(postJson(pA + "/api-keys", adminA, Map.of("name", "ci"))).get("apiKey").asText();
        mvc.perform(post("/api/v1/public/connect/workflows/" + wB + "/runs").header("X-ExiWave-Key", keyA).contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status(404));

        // the attempts are recorded as security events, visible in the Admin Console
        JsonNode sec = ok(getAs("/api/v1/admin/audit?security=true&outcome=DENIED&actorId=" + adminA.userId() + "&size=100", platform));
        assertThat(sec.get("totalItems").asLong()).isGreaterThanOrEqualTo(8);
        // existing authorized operations continue to work
        ok(getAs(pB + "/workflows/" + wB, adminB));
        ok(getAs(pA + "/workflows", adminA));
    }

    @Test
    void privilegeEscalationIsBlocked() throws Exception {
        Session platform = superAdmin();
        Object[] o = orgWithAdmin(platform, "Esc " + UUID.randomUUID().toString().substring(0, 6));
        String p = "/api/v1/connect/orgs/" + o[0];
        Session admin = (Session) o[1];
        Session viewer = signUp();
        ok(postJson(p + "/invitations", admin, Map.of("phoneNumber", viewer.phone(), "role", "VIEWER")));
        ok(postJson("/api/v1/connect/invitations/" + ok(getAs("/api/v1/connect/invitations", viewer)).get(0).get("id").asText() + "/accept", viewer));
        ok(getAs(p + "/workflows", viewer));
        postJson(p + "/workflows", viewer, Map.of("name", "x")).andExpect(status(403));
        patchJson(p + "/members/" + viewer.userId(), viewer, Map.of("role", "ORG_ADMIN")).andExpect(status(403));
        postJson(p + "/connectors", viewer, Map.of("name", "x", "type", "SANDBOX")).andExpect(status(403));
        getAs(p + "/api-keys", viewer).andExpect(status(403));
        // org admins are not platform admins
        putJson("/api/v1/admin/users/" + admin.userId() + "/platform-role", admin, Map.of("role", "SUPER_ADMIN")).andExpect(status(403));
        // platform admin (non-super) can read but not grant roles
        Session pa = signUp();
        platformAdmins.save(new PlatformAdmin(pa.userId(), PlatformRole.PLATFORM_ADMIN, null, Instant.now()));
        ok(getAs("/api/v1/admin/overview", pa));
        putJson("/api/v1/admin/users/" + pa.userId() + "/platform-role", pa, Map.of("role", "SUPER_ADMIN")).andExpect(status(403));
        postJson(p + "/workflows", pa, Map.of("name", "x")).andExpect(status(403));
    }

    // ------------------------------------------------------------------ Journey E
    @Test
    void journeyE_adminOverviewUsesPersistedData_andFiltersChangeResults() throws Exception {
        Session platform = superAdmin();
        Object[] o = orgWithAdmin(platform, "Analytics " + UUID.randomUUID().toString().substring(0, 6));
        String orgId = (String) o[0];
        String p = "/api/v1/connect/orgs/" + orgId;
        Session admin = (Session) o[1];
        String wid = ok(postJson(p + "/workflows", admin, Map.of("name", "noop"))).get("workflow").get("id").asText();
        ok(postJson(p + "/workflows/" + wid + "/publish", admin, Map.of()));
        String ex = ok(postJson(p + "/workflows/" + wid + "/runs", admin, Map.of())).get("id").asText();
        waitFor(admin, orgId, ex);

        JsonNode ov = ok(getAs("/api/v1/admin/overview", platform));
        Map<String, JsonNode> kpis = new HashMap<>();
        ov.get("kpis").forEach(k -> kpis.put(k.get("key").asText(), k));
        assertThat(kpis.get("uptime").get("available").asBoolean()).isFalse();
        assertThat(kpis.get("uptime").has("value")).isFalse();
        assertThat(kpis.get("workflows").get("value").asLong()).isGreaterThanOrEqualTo(1);
        assertThat(ov.get("health")).hasSizeGreaterThanOrEqualTo(5);

        // the date filter changes the result set: a window in the past has no executions
        String past = "?from=" + Instant.now().minus(Duration.ofDays(30)) + "&to=" + Instant.now().minus(Duration.ofDays(20));
        assertThat(ok(getAs(p + "/dashboard" + past, admin)).get("executions").asLong()).isZero();
        assertThat(ok(getAs(p + "/dashboard", admin)).get("executions").asLong()).isEqualTo(1);
        assertThat(ok(getAs(p + "/executions?status=FAILED", admin)).get("totalItems").asLong()).isZero();
        assertThat(ok(getAs(p + "/executions?status=SUCCEEDED", admin)).get("totalItems").asLong()).isEqualTo(1);

        // CSV export
        String csv = getAs(p + "/executions/export", admin).andExpect(status(200)).andReturn().getResponse().getContentAsString();
        assertThat(csv.lines().count()).isEqualTo(2);
    }

    // ------------------------------------------------------------------ API keys + webhooks
    @Test
    void apiKeyAndWebhookTriggers() throws Exception {
        Session platform = superAdmin();
        Object[] o = orgWithAdmin(platform, "Hooks " + UUID.randomUUID().toString().substring(0, 6));
        String orgId = (String) o[0];
        String p = "/api/v1/connect/orgs/" + orgId;
        Session admin = (Session) o[1];

        String apiWf = ok(postJson(p + "/workflows", admin, Map.of("name", "api", "definition", Map.of("nodes", List.of(node("t", "TRIGGER_API", Map.of()),
                node("x", "TRANSFORM", Map.of("set", Map.of("who", "{{input.name}}")))), "edges", List.of(edge("t", "x", null)))))).get("workflow").get("id").asText();
        ok(postJson(p + "/workflows/" + apiWf + "/publish", admin, Map.of()));
        JsonNode created = ok(postJson(p + "/api-keys", admin, Map.of("name", "partner", "rateLimitPerMin", 100)));
        String key = created.get("apiKey").asText();
        assertThat(ok(getAs(p + "/api-keys", admin)).toString()).doesNotContain(key);

        mvc.perform(post("/api/v1/public/connect/workflows/" + apiWf + "/runs").contentType(MediaType.APPLICATION_JSON).content("{}")).andExpect(status(401));
        JsonNode acc = data(mvc.perform(post("/api/v1/public/connect/workflows/" + apiWf + "/runs").header("X-ExiWave-Key", key).header("Idempotency-Key", "k1")
                .contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"Asha\"}")).andExpect(status(200)).andReturn());
        JsonNode again = data(mvc.perform(post("/api/v1/public/connect/workflows/" + apiWf + "/runs").header("X-ExiWave-Key", key).header("Idempotency-Key", "k1")
                .contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"Asha\"}")).andExpect(status(200)).andReturn());
        assertThat(again.get("executionId").asText()).isEqualTo(acc.get("executionId").asText());
        assertThat(again.get("duplicate").asBoolean()).isTrue();
        JsonNode d = waitFor(admin, orgId, acc.get("executionId").asText());
        assertThat(d.get("output").get("vars").get("who").asText()).isEqualTo("Asha");

        // rotate → old key stops working
        String rotated = ok(postJson(p + "/api-keys/" + created.get("key").get("id").asText() + "/rotate", admin)).get("apiKey").asText();
        mvc.perform(post("/api/v1/public/connect/workflows/" + apiWf + "/runs").header("X-ExiWave-Key", key).contentType(MediaType.APPLICATION_JSON).content("{}")).andExpect(status(401));
        mvc.perform(post("/api/v1/public/connect/workflows/" + apiWf + "/runs").header("X-ExiWave-Key", rotated).contentType(MediaType.APPLICATION_JSON).content("{}")).andExpect(status(200));

        // webhook with HMAC signature
        String hookWf = ok(postJson(p + "/workflows", admin, Map.of("name", "hook", "definition", Map.of("nodes", List.of(node("t", "TRIGGER_WEBHOOK", Map.of())), "edges", List.of()))))
                .get("workflow").get("id").asText();
        JsonNode pub = ok(postJson(p + "/workflows/" + hookWf + "/publish", admin, Map.of()));
        String endpoint = pub.get("trigger").get("endpoint").asText();
        String token = endpoint.substring(endpoint.lastIndexOf('/') + 1);
        String secret = ok(postJson(p + "/workflows/" + hookWf + "/webhook/reveal", admin)).get("secret").asText();
        String bodyJson = "{\"event\":\"paid\"}";
        String ts = String.valueOf(java.time.Instant.now().getEpochSecond());
        String good = "sha256=" + Hashing.hmacSha256Hex(secret, ts + "." + bodyJson);
        mvc.perform(post("/api/v1/public/connect/hooks/" + token).header("X-ExiWave-Signature", "sha256=deadbeef").header("X-ExiWave-Timestamp", ts)
                .header("Idempotency-Key", "evt-1").contentType(MediaType.APPLICATION_JSON).content(bodyJson)).andExpect(status(401));
        // the old body-only signature (no timestamp) is refused: it could be replayed forever
        mvc.perform(post("/api/v1/public/connect/hooks/" + token).header("X-ExiWave-Signature", "sha256=" + Hashing.hmacSha256Hex(secret, bodyJson))
                .header("Idempotency-Key", "evt-1").contentType(MediaType.APPLICATION_JSON).content(bodyJson)).andExpect(status(401));
        // a correctly signed but stale request is refused
        String old = String.valueOf(java.time.Instant.now().getEpochSecond() - 600);
        mvc.perform(post("/api/v1/public/connect/hooks/" + token).header("X-ExiWave-Signature", "sha256=" + Hashing.hmacSha256Hex(secret, old + "." + bodyJson))
                .header("X-ExiWave-Timestamp", old).header("Idempotency-Key", "evt-1").contentType(MediaType.APPLICATION_JSON).content(bodyJson)).andExpect(status(401));
        // an event without an id is refused
        mvc.perform(post("/api/v1/public/connect/hooks/" + token).header("X-ExiWave-Signature", good).header("X-ExiWave-Timestamp", ts)
                .contentType(MediaType.APPLICATION_JSON).content(bodyJson)).andExpect(status(400));
        JsonNode first = data(mvc.perform(post("/api/v1/public/connect/hooks/" + token).header("X-ExiWave-Signature", good).header("X-ExiWave-Timestamp", ts)
                .header("Idempotency-Key", "evt-1").contentType(MediaType.APPLICATION_JSON).content(bodyJson)).andExpect(status(200)).andReturn());
        assertThat(first.get("duplicate").asBoolean()).isFalse();
        // the same event again (a replay inside the window, or the sender retrying) starts nothing new
        JsonNode replayed = data(mvc.perform(post("/api/v1/public/connect/hooks/" + token).header("X-ExiWave-Signature", good).header("X-ExiWave-Timestamp", ts)
                .header("X-ExiWave-Event-Id", "evt-1").contentType(MediaType.APPLICATION_JSON).content(bodyJson)).andExpect(status(200)).andReturn());
        assertThat(replayed.get("duplicate").asBoolean()).isTrue();
        assertThat(replayed.get("executionId").asText()).isEqualTo(first.get("executionId").asText());
    }

    @Test
    void connectorSecretsAreNeverReturned_andSandboxIsLabelledSimulated() throws Exception {
        Session platform = superAdmin();
        Object[] o = orgWithAdmin(platform, "Secrets " + UUID.randomUUID().toString().substring(0, 6));
        String p = "/api/v1/connect/orgs/" + o[0];
        Session admin = (Session) o[1];
        JsonNode c = ok(postJson(p + "/connectors", admin, Map.of("name", "Secure", "type", "HTTP_API", "baseUrl", base() + "/secure", "authType", "BEARER", "secret", "s3cret")));
        assertThat(c.get("hasSecret").asBoolean()).isTrue();
        assertThat(c.toString()).doesNotContain("s3cret");
        assertThat(ok(postJson(p + "/connectors/" + c.get("id").asText() + "/test", admin)).get("ok").asBoolean()).isTrue();
        // wrong credential → FAILING, never CONNECTED
        ok(putJson(p + "/connectors/" + c.get("id").asText(), admin, Map.of("name", "Secure", "type", "HTTP_API", "baseUrl", base() + "/secure", "authType", "BEARER", "secret", "wrong")));
        assertThat(ok(postJson(p + "/connectors/" + c.get("id").asText() + "/test", admin)).get("ok").asBoolean()).isFalse();
        assertThat(ok(getAs(p + "/connectors/" + c.get("id").asText(), admin)).get("status").asText()).isEqualTo("FAILING");
        JsonNode sb = ok(postJson(p + "/connectors", admin, Map.of("name", "Sim", "type", "SANDBOX")));
        assertThat(sb.get("mode").asText()).isEqualTo("SANDBOX");
        assertThat(ok(postJson(p + "/connectors/" + sb.get("id").asText() + "/test", admin)).get("outcome").asText()).isEqualTo("SIMULATED");
    }

    @Test
    void cancellationOfQueuedExecution() throws Exception {
        Session platform = superAdmin();
        Object[] o = orgWithAdmin(platform, "Cancel " + UUID.randomUUID().toString().substring(0, 6));
        String orgId = (String) o[0];
        String p = "/api/v1/connect/orgs/" + orgId;
        Session admin = (Session) o[1];
        String sb = ok(postJson(p + "/connectors", admin, Map.of("name", "Slow", "type", "SANDBOX", "config", Map.of("latencyMs", 2500)))).get("id").asText();
        Map<String, Object> def = Map.of("nodes", List.of(node("t", "TRIGGER_MANUAL", Map.of()), node("a", "CALL_API", Map.of("connectorId", sb, "method", "GET")),
                node("b", "CALL_API", Map.of("connectorId", sb, "method", "GET"))), "edges", List.of(edge("t", "a", null), edge("a", "b", null)));
        String wid = ok(postJson(p + "/workflows", admin, Map.of("name", "slow", "definition", def))).get("workflow").get("id").asText();
        ok(postJson(p + "/workflows/" + wid + "/publish", admin, Map.of()));
        String ex = ok(postJson(p + "/workflows/" + wid + "/runs", admin, Map.of())).get("id").asText();
        await().atMost(Duration.ofSeconds(10)).until(() -> data(getAs(p + "/executions/" + ex, admin).andReturn()).get("execution").get("status").asText().equals("RUNNING"));
        ok(postJson(p + "/executions/" + ex + "/cancel", admin));
        JsonNode d = waitFor(admin, orgId, ex);
        assertThat(d.get("execution").get("status").asText()).isEqualTo("CANCELLED");
        assertThat(d.get("nodes").size()).isLessThan(3);
    }
}
