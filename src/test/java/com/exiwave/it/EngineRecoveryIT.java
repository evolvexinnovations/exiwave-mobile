package com.exiwave.it;

import com.exiwave.connect.domain.*;
import com.exiwave.connect.domain.ConnectEnums.*;
import com.exiwave.connect.engine.ExecutionEngine;
import com.exiwave.connect.support.Json;
import com.fasterxml.jackson.databind.JsonNode;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

import java.net.InetSocketAddress;
import java.time.Duration;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

/**
 * Durable execution: an execution whose server died continues from its checkpoint without repeating finished steps;
 * a step that was in flight with side effects is never repeated blindly (INTERRUPTED_UNCERTAIN → a person resumes);
 * a failed execution resumes from the failed step; the "needs attention" list; one organization can't take every worker.
 * The local HTTP server stands in for the business's API and counts every call (each call = a side effect).
 */
class EngineRecoveryIT extends AbstractIT {
    @Autowired ConnectRepositories.PlatformAdmins platformAdmins;
    @Autowired ConnectRepositories.Executions executions;
    @Autowired ConnectRepositories.NodeExecutions nodeRuns;
    @Autowired ConnectRepositories.Workflows workflows;
    @Autowired ExecutionEngine engine;

    static HttpServer server;
    static final AtomicInteger hits = new AtomicInteger();
    static volatile int status = 200;
    static volatile long slowMs = 0;

    @BeforeAll
    static void startServer() throws Exception {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/hit", ex -> {
            hits.incrementAndGet();
            byte[] b = "{\"ok\":true}".getBytes();
            ex.getResponseHeaders().add("Content-Type", "application/json");
            ex.sendResponseHeaders(status, b.length);
            ex.getResponseBody().write(b);
            ex.close();
        });
        server.createContext("/slow", ex -> {
            try { Thread.sleep(slowMs); } catch (InterruptedException ignored) { }
            byte[] b = "{}".getBytes();
            ex.getResponseHeaders().add("Content-Type", "application/json");
            ex.sendResponseHeaders(200, b.length);
            ex.getResponseBody().write(b);
            ex.close();
        });
        server.setExecutor(java.util.concurrent.Executors.newFixedThreadPool(16));
        server.start();
    }

    @AfterAll
    static void stopServer() { if (server != null) server.stop(0); }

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

    /** t → s1 (a=1) → api (POST /hit, a side effect) → s2 (b = a). */
    String publishedWorkflow(Org o) throws Exception {
        String conn = ok(postJson(o.p() + "/connectors", o.admin(), Map.of("name", "Shop API", "type", "HTTP_API",
                "baseUrl", "http://127.0.0.1:" + server.getAddress().getPort()))).get("id").asText();
        Map<String, Object> def = Map.of("nodes", List.of(node("t", "TRIGGER_MANUAL", Map.of()),
                        node("s1", "TRANSFORM", Map.of("set", Map.of("a", "1"))),
                        node("api", "CALL_API", Map.of("connectorId", conn, "method", "POST", "path", "/hit", "body", "{}")),
                        node("s2", "TRANSFORM", Map.of("set", Map.of("b", "{{vars.a}}-{{nodes.api.output.status}}")))),
                "edges", List.of(edge("t", "s1"), edge("s1", "api"), edge("api", "s2")));
        String wid = ok(postJson(o.p() + "/workflows", o.admin(), Map.of("name", "Order sync", "definition", def))).get("workflow").get("id").asText();
        ok(postJson(o.p() + "/workflows/" + wid + "/publish", o.admin(), Map.of()));
        return wid;
    }

    /** Puts an execution into the state a crashed server leaves behind: RUNNING, owned by a dead instance, with a checkpoint. */
    UUID crashedExecution(Org o, String wid, String checkpoint, List<String> doneSteps) {
        Workflow w = workflows.findById(UUID.fromString(wid)).orElseThrow();
        Instant now = Instant.now();
        WorkflowExecution e = executions.save(WorkflowExecution.create().setOrgId(UUID.fromString(o.id())).setWorkflowId(w.getId()).setVersionId(w.getCurrentVersionId())
                .setVersionNo(1).setTriggerType("TRIGGER_MANUAL").setStatus(ExecutionStatus.RUNNING).setTestRun(false).setInput("{}")
                .setCreatedAt(now).setStartedAt(now).setClaimedBy("crashed-task-1").setCheckpoint(checkpoint));
        int seq = 0;
        for (String step : doneSteps) {
            Object out = switch (step) { case "s1" -> Map.of("a", "1"); case "api" -> Map.of("status", 200, "body", Map.of("ok", true)); default -> Map.of(); };
            nodeRuns.save(NodeExecution.create().setExecutionId(e.getId()).setNodeId(step).setNodeType(step.equals("api") ? "CALL_API" : step.equals("t") ? "TRIGGER_MANUAL" : "TRANSFORM")
                    .setLabel(step).setStatus(NodeRunStatus.SUCCEEDED).setAttempts(1).setPort("out").setOutput(Json.write(out))
                    .setStartedAt(now).setFinishedAt(now).setDurationMs(1L).setSeq(++seq));
        }
        return e.getId();
    }

    WorkflowExecution waitDone(UUID id) {
        await().atMost(Duration.ofSeconds(30)).pollInterval(Duration.ofMillis(100)).until(() -> executions.findById(id).map(e -> e.getStatus().terminal()).orElse(false));
        return executions.findById(id).orElseThrow();
    }

    @Test
    void anExecutionWhoseServerDiedContinuesWithoutRepeatingFinishedSteps() throws Exception {
        Org o = org("Resume");
        String wid = publishedWorkflow(o);
        hits.set(0);
        String cp = Json.write(Map.of("v", 1, "queue", List.of("s2"), "visited", List.of("t", "s1", "api"), "seq", 3, "vars", Map.of("a", "1")));
        UUID id = crashedExecution(o, wid, cp, List.of("t", "s1", "api"));
        engine.recover();
        WorkflowExecution e = waitDone(id);
        assertThat(e.getStatus()).isEqualTo(ExecutionStatus.SUCCEEDED);
        assertThat(e.getResumeCount()).isEqualTo(1);
        assertThat(hits.get()).as("the API call that already happened is not repeated").isZero();
        assertThat(Json.map(e.getOutput()).get("vars")).isEqualTo(Map.of("a", "1", "b", "1-200"));
        assertThat(nodeRuns.findByExecutionIdOrderBySeq(id)).extracting(NodeExecution::getNodeId).containsExactly("t", "s1", "api", "s2");
    }

    @Test
    void aSideEffectStepInFlightIsNeverRepeatedBlindly_thenAPersonResumesIt() throws Exception {
        Org o = org("Uncertain");
        String wid = publishedWorkflow(o);
        hits.set(0);
        status = 200;
        String cp = Json.write(Map.of("v", 1, "queue", List.of("api"), "visited", List.of("t", "s1"), "seq", 2, "vars", Map.of("a", "1"), "inFlight", "api"));
        UUID id = crashedExecution(o, wid, cp, List.of("t", "s1"));
        engine.recover();
        WorkflowExecution e = waitDone(id);
        assertThat(e.getStatus()).isEqualTo(ExecutionStatus.FAILED);
        assertThat(e.getErrorCode()).isEqualTo("INTERRUPTED_UNCERTAIN");
        assertThat(e.getErrorMessage()).contains("\"api\"").contains("Resume");
        assertThat(hits.get()).isZero();
        // it is on the "needs attention" list
        assertThat(ok(getAs(o.p() + "/executions?attention=true", o.admin())).get("items")).extracting(j -> j.get("id").asText()).contains(id.toString());

        ok(postJson(o.p() + "/executions/" + id + "/resume", o.admin()));
        WorkflowExecution again = waitDone(id);
        assertThat(again.getStatus()).isEqualTo(ExecutionStatus.SUCCEEDED);
        assertThat(hits.get()).as("run exactly once, after the person resumed it").isEqualTo(1);
        assertThat(ok(getAs(o.p() + "/executions?attention=true", o.admin())).get("items")).extracting(j -> j.get("id").asText()).doesNotContain(id.toString());
    }

    @Test
    void aFailedExecutionResumesFromTheFailedStep() throws Exception {
        Org o = org("Failed");
        String wid = publishedWorkflow(o);
        hits.set(0);
        status = 500;
        String ex = ok(postJson(o.p() + "/workflows/" + wid + "/runs", o.admin(), Map.of())).get("id").asText();
        WorkflowExecution failed = waitDone(UUID.fromString(ex));
        assertThat(failed.getStatus()).isEqualTo(ExecutionStatus.FAILED);
        assertThat(failed.getErrorMessage()).contains("\"api\"");
        int callsBefore = hits.get();

        status = 200; // the business fixed its system
        ok(postJson(o.p() + "/executions/" + ex + "/resume", o.admin()));
        WorkflowExecution done = waitDone(UUID.fromString(ex));
        assertThat(done.getStatus()).isEqualTo(ExecutionStatus.SUCCEEDED);
        assertThat(hits.get()).isEqualTo(callsBefore + 1);
        List<NodeExecution> runs = nodeRuns.findByExecutionIdOrderBySeq(UUID.fromString(ex));
        assertThat(runs.stream().filter(r -> r.getNodeId().equals("s1")).count()).as("steps before the failure are not run again").isEqualTo(1);
        assertThat(runs.stream().filter(r -> r.getNodeId().equals("api")).map(NodeExecution::getStatus)).containsExactly(NodeRunStatus.FAILED, NodeRunStatus.SUCCEEDED);
        // a finished execution can't be resumed again
        postJson(o.p() + "/executions/" + ex + "/resume", o.admin()).andExpect(status(409));
    }

    @Test
    void anotherOrganizationCanResumeNothingOfOurs() throws Exception {
        Org a = org("Owner");
        Org b = org("Other");
        String wid = publishedWorkflow(a);
        status = 500;
        String ex = ok(postJson(a.p() + "/workflows/" + wid + "/runs", a.admin(), Map.of())).get("id").asText();
        waitDone(UUID.fromString(ex));
        postJson(b.p() + "/executions/" + ex + "/resume", b.admin()).andExpect(status(404));
        postJson(a.p() + "/executions/" + ex + "/resume", b.admin()).andExpect(status(404)); // not a member: existence is not revealed
        status = 200;
    }

    @Test
    void oneBusyOrganizationCannotTakeEveryWorker() throws Exception {
        Org busy = org("Busy");
        Org small = org("Small");
        slowMs = 1500;
        String slowConn = ok(postJson(busy.p() + "/connectors", busy.admin(), Map.of("name", "Slow", "type", "HTTP_API",
                "baseUrl", "http://127.0.0.1:" + server.getAddress().getPort()))).get("id").asText();
        Map<String, Object> slowDef = Map.of("nodes", List.of(node("t", "TRIGGER_MANUAL", Map.of()),
                node("api", "CALL_API", Map.of("connectorId", slowConn, "method", "GET", "path", "/slow"))), "edges", List.of(edge("t", "api")));
        String slowWf = ok(postJson(busy.p() + "/workflows", busy.admin(), Map.of("name", "Slow", "definition", slowDef))).get("workflow").get("id").asText();
        ok(postJson(busy.p() + "/workflows/" + slowWf + "/publish", busy.admin(), Map.of()));
        Map<String, Object> quickDef = Map.of("nodes", List.of(node("t", "TRIGGER_MANUAL", Map.of()), node("s", "TRANSFORM", Map.of("set", Map.of("x", "1")))),
                "edges", List.of(edge("t", "s")));
        String quickWf = ok(postJson(small.p() + "/workflows", small.admin(), Map.of("name", "Quick", "definition", quickDef))).get("workflow").get("id").asText();
        ok(postJson(small.p() + "/workflows/" + quickWf + "/publish", small.admin(), Map.of()));

        List<String> flood = new ArrayList<>();
        for (int i = 0; i < 12; i++) flood.add(ok(postJson(busy.p() + "/workflows/" + slowWf + "/runs", busy.admin(), Map.of())).get("id").asText());
        Thread.sleep(300);
        String q = ok(postJson(small.p() + "/workflows/" + quickWf + "/runs", small.admin(), Map.of())).get("id").asText();
        WorkflowExecution quick = waitDone(UUID.fromString(q));
        long waited = Duration.between(quick.getCreatedAt(), quick.getFinishedAt()).toMillis();
        System.out.println("FAIRNESS small org waited " + waited + "ms behind 12 slow runs of another org");
        assertThat(quick.getStatus()).isEqualTo(ExecutionStatus.SUCCEEDED);
        assertThat(waited).as("the small org got a worker before the flood finished (12 x 1.5 s)").isLessThan(3000);
        // the busy org never had more than its share running at once
        long running = executions.countByOrgIdAndStatusIn(UUID.fromString(busy.id()), List.of(ExecutionStatus.RUNNING));
        assertThat(running).isLessThanOrEqualTo(3);
        for (String id : flood) waitDone(UUID.fromString(id));
        slowMs = 0;
    }
}
