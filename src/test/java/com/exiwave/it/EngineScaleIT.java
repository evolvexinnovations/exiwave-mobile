package com.exiwave.it;

import com.exiwave.connect.domain.ConnectEnums.*;
import com.exiwave.connect.domain.ConnectRepositories;
import com.exiwave.connect.domain.PlatformAdmin;
import com.exiwave.connect.domain.WorkflowExecution;
import com.fasterxml.jackson.databind.JsonNode;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;

import java.net.InetSocketAddress;
import java.time.Duration;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

/** G1 validation: long background workflows, concurrent runs, duplicate deliveries and transient-failure retries. */
class EngineScaleIT extends AbstractIT {
    @Autowired ConnectRepositories.PlatformAdmins platformAdmins;
    @Autowired ConnectRepositories.Executions executions;
    @Autowired ConnectRepositories.NodeExecutions nodeRuns;

    static HttpServer server;
    static final AtomicInteger calls = new AtomicInteger();
    static volatile int failFirst = 0;

    @BeforeAll
    static void start() throws Exception {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/flaky", ex -> {
            int n = calls.incrementAndGet();
            int code = n <= failFirst ? 503 : 200;
            byte[] b = ("{\"call\":" + n + "}").getBytes();
            ex.getResponseHeaders().add("Content-Type", "application/json");
            ex.sendResponseHeaders(code, b.length);
            ex.getResponseBody().write(b);
            ex.close();
        });
        server.start();
    }

    @AfterAll
    static void stop() { if (server != null) server.stop(0); }

    JsonNode ok(org.springframework.test.web.servlet.ResultActions r) throws Exception {
        var res = r.andReturn();
        assertThat(res.getResponse().getStatus()).as(res.getResponse().getContentAsString()).isEqualTo(200);
        return data(res);
    }

    static Map<String, Object> node(String id, String type, Map<String, Object> config) {
        Map<String, Object> n = new LinkedHashMap<>();
        n.put("id", id); n.put("type", type); n.put("label", id); n.put("position", Map.of("x", 0, "y", 0)); n.put("config", config);
        return n;
    }

    static Map<String, Object> edge(String from, String to) { return Map.of("id", from + "-" + to, "source", from, "target", to); }

    record Org(String id, Session admin, String p) {}

    Org org(String name) throws Exception {
        Session platform = signUp();
        platformAdmins.save(new PlatformAdmin(platform.userId(), PlatformRole.SUPER_ADMIN, null, Instant.now()));
        Session admin = signUp();
        String orgId = ok(postJson("/api/v1/admin/organizations", platform, Map.of("name", name + " " + UUID.randomUUID().toString().substring(0, 6),
                "category", "GOVERNMENT", "adminPhoneNumber", admin.phone()))).get("id").asText();
        JsonNode inv = ok(getAs("/api/v1/connect/invitations", admin));
        ok(postJson("/api/v1/connect/invitations/" + inv.get(0).get("id").asText() + "/accept", admin));
        return new Org(orgId, admin, "/api/v1/connect/orgs/" + orgId);
    }

    String chain(Org o, String trigger, int steps) throws Exception {
        List<Map<String, Object>> nodes = new ArrayList<>(List.of(node("t", trigger, Map.of())));
        List<Map<String, Object>> edges = new ArrayList<>();
        String prev = "t";
        for (int i = 0; i < steps; i++) {
            nodes.add(node("s" + i, "TRANSFORM", Map.of("set", Map.of("last", String.valueOf(i)))));
            edges.add(edge(prev, "s" + i));
            prev = "s" + i;
        }
        String wid = ok(postJson(o.p() + "/workflows", o.admin(), Map.of("name", "Chain " + steps, "definition", Map.of("nodes", nodes, "edges", edges)))).get("workflow").get("id").asText();
        JsonNode pub = ok(postJson(o.p() + "/workflows/" + wid + "/publish", o.admin(), Map.of()));
        assertThat(pub.toString()).doesNotContain("\"severity\":\"ERROR\"");
        return wid;
    }

    WorkflowExecution done(UUID id, int seconds) {
        await().atMost(Duration.ofSeconds(seconds)).pollInterval(Duration.ofMillis(200)).until(() -> executions.findById(id).map(e -> e.getStatus().terminal()).orElse(false));
        return executions.findById(id).orElseThrow();
    }

    @Test
    void longBackgroundWorkflowsRunEveryStep() throws Exception {
        Org o = org("Scale");
        for (int steps : new int[]{70, 200, 490}) {
            String wid = chain(o, "TRIGGER_MANUAL", steps);
            String ex = ok(postJson(o.p() + "/workflows/" + wid + "/runs", o.admin(), Map.of())).get("id").asText();
            WorkflowExecution e = done(UUID.fromString(ex), 120);
            System.out.println("ENGINE-SCALE steps=" + steps + " status=" + e.getStatus() + " ms=" + e.getDurationMs() + " code=" + e.getErrorCode());
            assertThat(e.getStatus()).as(steps + " steps: " + e.getErrorMessage()).isEqualTo(ExecutionStatus.SUCCEEDED);
            assertThat(nodeRuns.countByExecutionId(e.getId())).isEqualTo(steps + 1);
            assertThat(e.getOutput()).contains("\"last\":\"" + (steps - 1) + "\"");
        }
    }

    @Test
    void manyConcurrentRunsAcrossOrganizationsAllFinish() throws Exception {
        List<Org> orgs = List.of(org("C1"), org("C2"), org("C3"));
        Map<Org, String> wf = new HashMap<>();
        for (Org o : orgs) wf.put(o, chain(o, "TRIGGER_MANUAL", 10));
        List<String> ids = new ArrayList<>();
        for (int i = 0; i < 20; i++) for (Org o : orgs) ids.add(ok(postJson(o.p() + "/workflows/" + wf.get(o) + "/runs", o.admin(), Map.of())).get("id").asText());
        await().atMost(Duration.ofSeconds(120)).pollInterval(Duration.ofMillis(100)).until(() ->
                ids.stream().allMatch(id -> executions.findById(UUID.fromString(id)).map(e -> e.getStatus().terminal()).orElse(false)));
        Instant first = null, last = null;
        for (String id : ids) {
            WorkflowExecution e = executions.findById(UUID.fromString(id)).orElseThrow();
            assertThat(e.getStatus()).isEqualTo(ExecutionStatus.SUCCEEDED);
            if (first == null || e.getCreatedAt().isBefore(first)) first = e.getCreatedAt();
            if (last == null || e.getFinishedAt().isAfter(last)) last = e.getFinishedAt();
        }
        long span = Duration.between(first, last).toMillis();
        System.out.println("ENGINE-SCALE concurrent runs=" + ids.size() + " (3 orgs x 20, 11 steps) first queued -> last finished " + span + " ms");
        assertThat(span).isLessThan(15_000);
    }

    @Test
    void duplicateDeliveriesOfTheSameRequestStartOneExecution() throws Exception {
        Org o = org("Dupes");
        String wid = chain(o, "TRIGGER_API", 3);
        String key = ok(postJson(o.p() + "/api-keys", o.admin(), Map.of("name", "dup test"))).get("apiKey").asText();
        ExecutorService pool = Executors.newFixedThreadPool(8);
        List<Future<String>> f = new ArrayList<>();
        for (int i = 0; i < 16; i++) f.add(pool.submit(() -> {
            var r = mvc.perform(post("/api/v1/public/connect/workflows/" + wid + "/runs").header("X-ExiWave-Key", key).header("Idempotency-Key", "order-77")
                    .contentType(MediaType.APPLICATION_JSON).content("{\"input\":{\"order\":77}}")).andReturn();
            return r.getResponse().getStatus() == 200 ? data(r).get("executionId").asText() : "HTTP " + r.getResponse().getStatus() + " " + r.getResponse().getContentAsString();
        }));
        Set<String> ids = new HashSet<>();
        for (Future<String> x : f) ids.add(x.get(30, TimeUnit.SECONDS));
        pool.shutdown();
        assertThat(ids).as("16 simultaneous deliveries with one Idempotency-Key").hasSize(1);
        assertThat(executions.findAll().stream().filter(e -> e.getWorkflowId().toString().equals(wid)).count()).isEqualTo(1);
    }

    @Test
    void aTransientFailureIsRetriedAndSucceeds() throws Exception {
        Org o = org("Retry");
        String conn = ok(postJson(o.p() + "/connectors", o.admin(), Map.of("name", "Flaky", "type", "HTTP_API",
                "baseUrl", "http://127.0.0.1:" + server.getAddress().getPort()))).get("id").asText();
        Map<String, Object> api = node("api", "CALL_API", Map.of("connectorId", conn, "method", "GET", "path", "/flaky"));
        api.put("retry", Map.of("maxAttempts", 3, "backoffMs", 50));
        String wid = ok(postJson(o.p() + "/workflows", o.admin(), Map.of("name", "Retry", "definition",
                Map.of("nodes", List.of(node("t", "TRIGGER_MANUAL", Map.of()), api), "edges", List.of(edge("t", "api")))))).get("workflow").get("id").asText();
        ok(postJson(o.p() + "/workflows/" + wid + "/publish", o.admin(), Map.of()));
        calls.set(0);
        failFirst = 2; // 503, 503, then 200
        String ex = ok(postJson(o.p() + "/workflows/" + wid + "/runs", o.admin(), Map.of())).get("id").asText();
        WorkflowExecution e = done(UUID.fromString(ex), 30);
        assertThat(e.getStatus()).isEqualTo(ExecutionStatus.SUCCEEDED);
        var run = nodeRuns.findByExecutionIdOrderBySeq(e.getId()).stream().filter(r -> r.getNodeId().equals("api")).findFirst().orElseThrow();
        assertThat(run.getAttempts()).isEqualTo(3);
        assertThat(calls.get()).isEqualTo(3);
        failFirst = 0;
    }
}
