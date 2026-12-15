package com.exiwave.it;

import com.exiwave.connect.approval.ApprovalService;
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
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;

import java.net.InetSocketAddress;
import java.time.Duration;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

/**
 * G8 approvals end to end against real PostgreSQL + Redis and the real engine: a purchase request goes through Manager →
 * Finance (both must approve) → Director, then the purchase API is called exactly once. The execution holds no worker while
 * it waits. Also: rejection branch, expiry, delegation, cancellation, self-approval, wrong person, other organization,
 * duplicate and simultaneous decisions, notifications.
 */
class ApprovalsIT extends AbstractIT {
    @Autowired ConnectRepositories.PlatformAdmins platformAdmins;
    @Autowired ConnectRepositories.Executions executions;
    @Autowired ConnectRepositories.NodeExecutions nodeRuns;
    @Autowired ConnectRepositories.Notifications notifications;
    @Autowired ApprovalService approvals;
    @Autowired NamedParameterJdbcTemplate jdbc;

    static HttpServer server;
    static final AtomicInteger purchases = new AtomicInteger();

    @BeforeAll
    static void start() throws Exception {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/purchase", ex -> {
            purchases.incrementAndGet();
            byte[] b = "{\"po\":\"PO-1\"}".getBytes();
            ex.getResponseHeaders().add("Content-Type", "application/json");
            ex.sendResponseHeaders(200, b.length);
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

    static Map<String, Object> edge(String from, String to, String port) {
        Map<String, Object> e = new LinkedHashMap<>(Map.of("id", from + "-" + to + "-" + port, "source", from, "target", to));
        if (port != null) e.put("sourceHandle", port);
        return e;
    }

    record Org(String id, Session admin, String p, Map<String, Session> people) {}

    Org org(String name, String... roles) throws Exception {
        Session platform = signUp();
        platformAdmins.save(new PlatformAdmin(platform.userId(), PlatformRole.SUPER_ADMIN, null, Instant.now()));
        Session admin = signUp();
        String orgId = ok(postJson("/api/v1/admin/organizations", platform, Map.of("name", name + " " + UUID.randomUUID().toString().substring(0, 6),
                "category", "GOVERNMENT", "adminPhoneNumber", admin.phone()))).get("id").asText();
        JsonNode inv = ok(getAs("/api/v1/connect/invitations", admin));
        ok(postJson("/api/v1/connect/invitations/" + inv.get(0).get("id").asText() + "/accept", admin));
        String p = "/api/v1/connect/orgs/" + orgId;
        Map<String, Session> people = new LinkedHashMap<>();
        for (String r : roles) {
            String[] kv = r.split(":");
            Session s = signUp();
            ok(postJson(p + "/invitations", admin, Map.of("phoneNumber", s.phone(), "role", kv[1])));
            JsonNode mine = ok(getAs("/api/v1/connect/invitations", s));
            ok(postJson("/api/v1/connect/invitations/" + mine.get(0).get("id").asText() + "/accept", s));
            people.put(kv[0], s);
        }
        return new Org(orgId, admin, p, people);
    }

    String connector(Org o) throws Exception {
        return ok(postJson(o.p() + "/connectors", o.admin(), Map.of("name", "ERP", "type", "HTTP_API", "baseUrl", "http://127.0.0.1:" + server.getAddress().getPort()))).get("id").asText();
    }

    String publish(Org o, String name, List<Map<String, Object>> nodes, List<Map<String, Object>> edges) throws Exception {
        String wid = ok(postJson(o.p() + "/workflows", o.admin(), Map.of("name", name, "definition", Map.of("nodes", nodes, "edges", edges)))).get("workflow").get("id").asText();
        JsonNode pub = ok(postJson(o.p() + "/workflows/" + wid + "/publish", o.admin(), Map.of()));
        assertThat(pub.toString()).doesNotContain("\"severity\":\"ERROR\"");
        return wid;
    }

    WorkflowExecution status(String ex, ExecutionStatus want) {
        await().atMost(Duration.ofSeconds(20)).pollInterval(Duration.ofMillis(100)).until(() -> executions.findById(UUID.fromString(ex)).map(e -> e.getStatus() == want).orElse(false));
        return executions.findById(UUID.fromString(ex)).orElseThrow();
    }

    JsonNode pendingFor(Org o, Session s, int expected) throws Exception {
        JsonNode[] out = new JsonNode[1];
        await().atMost(Duration.ofSeconds(20)).pollInterval(Duration.ofMillis(100)).until(() -> {
            out[0] = data(getAs(o.p() + "/approvals?scope=mine", s).andReturn()).get("items");
            return out[0].size() == expected;
        });
        return out[0];
    }

    @Test
    void purchaseGoesThroughThreeLevelsThenRunsOnce() throws Exception {
        Org o = org("Procure", "manager:OPERATOR", "fin1:OPERATOR", "fin2:OPERATOR", "director:ORG_ADMIN", "clerk:VIEWER");
        Map<String, Session> p = o.people();
        String conn = connector(o);
        List<Map<String, Object>> nodes = List.of(node("t", "TRIGGER_MANUAL", Map.of()),
                node("mgr", "APPROVAL", Map.of("title", "Purchase {{input.item}}", "approvers", List.of(p.get("manager").userId().toString()), "mode", "ANY")),
                node("fin", "APPROVAL", Map.of("title", "Finance: {{input.item}}", "approvers", List.of(p.get("fin1").userId().toString(), p.get("fin2").userId().toString()), "mode", "ALL")),
                node("dir", "APPROVAL", Map.of("title", "Director: {{input.item}}", "approvers", List.of(p.get("director").userId().toString()))),
                node("buy", "CALL_API", Map.of("connectorId", conn, "method", "POST", "path", "/purchase", "body", "{\"item\":\"{{input.item}}\"}")),
                node("no", "TRANSFORM", Map.of("set", Map.of("outcome", "rejected"))));
        List<Map<String, Object>> edges = List.of(edge("t", "mgr", null), edge("mgr", "fin", "approved"), edge("fin", "dir", "approved"), edge("dir", "buy", "approved"),
                edge("mgr", "no", "rejected"), edge("fin", "no", "rejected"));
        // fin and dir share "no" — a join; dir's own rejected port stays unconnected (ends the run)
        String wid = publish(o, "Purchase request", nodes, edges);
        purchases.set(0);
        String ex = ok(postJson(o.p() + "/workflows/" + wid + "/runs", o.admin(), Map.of("input", Map.of("item", "Laptops")))).get("id").asText();

        WorkflowExecution w = status(ex, ExecutionStatus.WAITING_APPROVAL);
        assertThat(w.getClaimedBy()).as("no worker holds a waiting execution").isNull();
        JsonNode m = pendingFor(o, p.get("manager"), 1);
        assertThat(m.get(0).get("title").asText()).isEqualTo("Purchase Laptops");
        assertThat(m.get(0).get("canDecide").asBoolean()).isTrue();
        // notified in-app (and by push). The push goes out on another thread after the approval is saved, so it can
        // land a moment after the approval shows (CI failed here on 13 Dec when it checked straight away).
        await().atMost(Duration.ofSeconds(10)).pollInterval(Duration.ofMillis(100)).untilAsserted(() -> {
            assertThat(notifications.findAll().stream().anyMatch(n -> p.get("manager").userId().equals(n.getRecipientUserId()) && n.getSubject().contains("Purchase Laptops"))).isTrue();
            assertThat(PushCapture.SEEN.stream().anyMatch(e -> e.userId().equals(p.get("manager").userId()) && e.type().equals(ApprovalService.PUSH_TYPE))).isTrue();
        });

        // someone who isn't an approver can't decide; a viewer can't see other people's approvals
        String mgrApproval = m.get(0).get("id").asText();
        postJson(o.p() + "/approvals/" + mgrApproval + "/decision", p.get("fin1"), Map.of("decision", "APPROVE")).andExpect(status(403));
        // a viewer sees open approvals read-only (like executions) but can't decide them
        JsonNode seen = ok(getAs(o.p() + "/approvals?scope=pending", p.get("clerk"))).get("items");
        assertThat(seen.get(0).get("canDecide").asBoolean()).isFalse();
        postJson(o.p() + "/approvals/" + seen.get(0).get("id").asText() + "/decision", p.get("clerk"), Map.of("decision", "APPROVE")).andExpect(status(403));

        ok(postJson(o.p() + "/approvals/" + mgrApproval + "/decision", p.get("manager"), Map.of("decision", "APPROVE", "comment", "Needed for the new hires")));
        postJson(o.p() + "/approvals/" + mgrApproval + "/decision", p.get("manager"), Map.of("decision", "APPROVE")).andExpect(status(409));

        // finance: both must approve
        String fin = pendingFor(o, p.get("fin1"), 1).get(0).get("id").asText();
        ok(postJson(o.p() + "/approvals/" + fin + "/decision", p.get("fin1"), Map.of("decision", "APPROVE")));
        Thread.sleep(500);
        assertThat(executions.findById(UUID.fromString(ex)).orElseThrow().getStatus()).as("still waiting for fin2").isEqualTo(ExecutionStatus.WAITING_APPROVAL);
        ok(postJson(o.p() + "/approvals/" + fin + "/decision", p.get("fin2"), Map.of("decision", "APPROVE")));

        String dir = pendingFor(o, p.get("director"), 1).get(0).get("id").asText();
        assertThat(purchases.get()).as("nothing bought before the last approval").isZero();
        ok(postJson(o.p() + "/approvals/" + dir + "/decision", p.get("director"), Map.of("decision", "APPROVE")));

        WorkflowExecution done = status(ex, ExecutionStatus.SUCCEEDED);
        assertThat(purchases.get()).isEqualTo(1);
        var steps = nodeRuns.findByExecutionIdOrderBySeq(done.getId());
        assertThat(steps).extracting(r -> r.getNodeId() + ":" + r.getPort()).containsExactly("t:out", "mgr:approved", "fin:approved", "dir:approved", "buy:out");
        assertThat(steps.get(1).getOutput()).contains("Needed for the new hires");
        // history lists all three, each separately decided
        JsonNode hist = ok(getAs(o.p() + "/approvals?scope=history", o.admin())).get("items");
        assertThat(hist).hasSize(3);
        assertThat(hist.findValuesAsText("status")).containsOnly("APPROVED");
        // audit trail
        assertThat(ok(getAs(o.p() + "/audit?action=APPROVAL_APPROVED", o.admin())).get("totalItems").asLong()).isGreaterThanOrEqualTo(4);
    }

    @Autowired com.exiwave.connect.engine.ExecutionEngine engine;

    /** A server restart (or a recovery sweep long after the deadline) while an approval waits changes nothing; the decision still resumes it once. */
    @Test
    void waitingSurvivesRestartAndRecoverySweeps() throws Exception {
        Org o = org("Restart", "manager:OPERATOR");
        String conn = connector(o);
        String wid = publish(o, "Restart path", List.of(node("t", "TRIGGER_MANUAL", Map.of()),
                node("a", "APPROVAL", Map.of("title", "Approve PO", "approvers", List.of(o.people().get("manager").userId().toString()))),
                node("buy", "CALL_API", Map.of("connectorId", conn, "method", "POST", "path", "/purchase", "body", "{}"))),
                List.of(edge("t", "a", null), edge("a", "buy", "approved")));
        purchases.set(0);
        String ex = ok(postJson(o.p() + "/workflows/" + wid + "/runs", o.admin(), Map.of())).get("id").asText();
        String id = pendingFor(o, o.people().get("manager"), 1).get(0).get("id").asText();
        WorkflowExecution w = status(ex, ExecutionStatus.WAITING_APPROVAL);
        assertThat(w.getClaimedBy()).as("no worker is held while waiting").isNull();
        // pretend it has been waiting for days, then run the restart recovery and the queue as a fresh instance would
        jdbc.update("update workflow_execution set created_at = now() - interval '10 days', started_at = now() - interval '10 days' where id = :id",
                new org.springframework.jdbc.core.namedparam.MapSqlParameterSource("id", UUID.fromString(ex)));
        engine.recover();
        Thread.sleep(500);
        assertThat(executions.findById(UUID.fromString(ex)).orElseThrow().getStatus()).isEqualTo(ExecutionStatus.WAITING_APPROVAL);
        assertThat(jdbc.queryForObject("select count(*) from connect_approval where execution_id = :id",
                new org.springframework.jdbc.core.namedparam.MapSqlParameterSource("id", UUID.fromString(ex)), Long.class)).isEqualTo(1);
        ok(postJson(o.p() + "/approvals/" + id + "/decision", o.people().get("manager"), Map.of("decision", "APPROVE")));
        status(ex, ExecutionStatus.SUCCEEDED);
        assertThat(purchases.get()).isEqualTo(1);
    }

    /** A test run never asks anyone: the owner picks which way the approval goes (approved by default). */
    @Test
    void testRunsLetTheOwnerPickTheOutcome() throws Exception {
        Org o = org("TestPick", "manager:OPERATOR");
        String wid = publish(o, "Pick path", List.of(node("t", "TRIGGER_MANUAL", Map.of()),
                node("a", "APPROVAL", Map.of("title", "Approve", "approvers", List.of(o.people().get("manager").userId().toString()))),
                node("y", "TRANSFORM", Map.of("set", Map.of("outcome", "approved"))), node("n", "TRANSFORM", Map.of("set", Map.of("outcome", "rejected"))),
                node("x", "TRANSFORM", Map.of("set", Map.of("outcome", "expired")))),
                List.of(edge("t", "a", null), edge("a", "y", "approved"), edge("a", "n", "rejected"), edge("a", "x", "expired")));
        for (var c : Map.of("APPROVE", "approved", "REJECT", "rejected", "EXPIRE", "expired", "bogus", "approved").entrySet()) {
            String ex = ok(postJson(o.p() + "/workflows/" + wid + "/test", o.admin(), Map.of("input", Map.of("_test", Map.of("approvals", c.getKey()))))).get("id").asText();
            assertThat(status(ex, ExecutionStatus.SUCCEEDED).getOutput()).as(c.getKey()).contains("\"outcome\":\"" + c.getValue() + "\"");
        }
        String plain = ok(postJson(o.p() + "/workflows/" + wid + "/test", o.admin(), Map.of())).get("id").asText();
        assertThat(status(plain, ExecutionStatus.SUCCEEDED).getOutput()).contains("\"outcome\":\"approved\"");
        assertThat(jdbc.queryForObject("select count(*) from connect_approval a join workflow_execution e on e.id = a.execution_id where e.workflow_id = :w",
                new org.springframework.jdbc.core.namedparam.MapSqlParameterSource("w", UUID.fromString(wid)), Long.class)).as("nobody was asked").isZero();
    }

    @Test
    void rejectionNeedsAReasonAndTakesTheRejectedBranch() throws Exception {
        Org o = org("Reject", "manager:OPERATOR");
        String conn = connector(o);
        String wid = publish(o, "Reject path", List.of(node("t", "TRIGGER_MANUAL", Map.of()),
                node("a", "APPROVAL", Map.of("title", "Approve refund", "approvers", List.of(o.people().get("manager").userId().toString()))),
                node("buy", "CALL_API", Map.of("connectorId", conn, "method", "POST", "path", "/purchase", "body", "{}")),
                node("no", "TRANSFORM", Map.of("set", Map.of("outcome", "rejected")))),
                List.of(edge("t", "a", null), edge("a", "buy", "approved"), edge("a", "no", "rejected")));
        purchases.set(0);
        String ex = ok(postJson(o.p() + "/workflows/" + wid + "/runs", o.admin(), Map.of())).get("id").asText();
        String id = pendingFor(o, o.people().get("manager"), 1).get(0).get("id").asText();
        postJson(o.p() + "/approvals/" + id + "/decision", o.people().get("manager"), Map.of("decision", "REJECT")).andExpect(status(400));
        ok(postJson(o.p() + "/approvals/" + id + "/decision", o.people().get("manager"), Map.of("decision", "REJECT", "comment", "Over budget")));
        WorkflowExecution done = status(ex, ExecutionStatus.SUCCEEDED);
        assertThat(done.getOutput()).contains("\"outcome\":\"rejected\"");
        assertThat(purchases.get()).isZero();
    }

    @Test
    void anApprovalThatNobodyDecidesExpiresAndEscalatesOnce() throws Exception {
        Org o = org("Expire", "manager:OPERATOR");
        String wid = publish(o, "Expiry", List.of(node("t", "TRIGGER_MANUAL", Map.of()),
                node("a", "APPROVAL", Map.of("title", "Approve leave", "approvers", List.of(o.people().get("manager").userId().toString()), "deadlineHours", 48, "escalateAfterHours", 24)),
                node("late", "TRANSFORM", Map.of("set", Map.of("outcome", "expired")))),
                List.of(edge("t", "a", null), edge("a", "late", "expired")));
        String ex = ok(postJson(o.p() + "/workflows/" + wid + "/runs", o.admin(), Map.of())).get("id").asText();
        String id = pendingFor(o, o.people().get("manager"), 1).get(0).get("id").asText();
        // a day later nobody has decided: owners and admins are reminded, once
        jdbc.update("update connect_approval set escalate_at = now() - interval '1 minute' where id = :id", Map.of("id", UUID.fromString(id)));
        approvals.sweep();
        approvals.sweep();
        assertThat(ok(getAs(o.p() + "/audit?action=APPROVAL_ESCALATED", o.admin())).get("totalItems").asLong()).isEqualTo(1);
        assertThat(notifications.findAll().stream().filter(n -> o.admin().userId().equals(n.getRecipientUserId()) && n.getSubject().startsWith("Approval still waiting")).count()).isEqualTo(1);
        // past the deadline: the expired branch runs, and a late decision is refused
        jdbc.update("update connect_approval set deadline_at = now() - interval '1 minute' where id = :id", Map.of("id", UUID.fromString(id)));
        postJson(o.p() + "/approvals/" + id + "/decision", o.people().get("manager"), Map.of("decision", "APPROVE")).andExpect(status(409));
        approvals.sweep();
        WorkflowExecution done = status(ex, ExecutionStatus.SUCCEEDED);
        assertThat(done.getOutput()).contains("\"outcome\":\"expired\"");
    }

    @Test
    void delegationCancellationSelfApprovalAndOtherOrganizations() throws Exception {
        Org o = org("Rules", "manager:OPERATOR", "deputy:OPERATOR", "clerk:VIEWER");
        Org other = org("Elsewhere");
        Map<String, Session> p = o.people();
        String wid = publish(o, "Rules", List.of(node("t", "TRIGGER_MANUAL", Map.of()),
                node("a", "APPROVAL", Map.of("title", "Approve contract", "approvers", List.of(p.get("manager").userId().toString())))),
                List.of(edge("t", "a", null)));
        String ex = ok(postJson(o.p() + "/workflows/" + wid + "/runs", o.admin(), Map.of())).get("id").asText();
        String id = pendingFor(o, p.get("manager"), 1).get(0).get("id").asText();
        // another organization can't see or decide it
        getAs(other.p() + "/approvals/" + id, other.admin()).andExpect(status(404));
        postJson(o.p() + "/approvals/" + id + "/decision", other.admin(), Map.of("decision", "APPROVE")).andExpect(status(404));
        // a viewer who isn't an approver can't hand it on; the manager can
        postJson(o.p() + "/approvals/" + id + "/delegate", p.get("clerk"), Map.of("userId", p.get("deputy").userId().toString())).andExpect(status(403));
        ok(postJson(o.p() + "/approvals/" + id + "/delegate", p.get("manager"), Map.of("userId", p.get("deputy").userId().toString(), "comment", "On leave")));
        postJson(o.p() + "/approvals/" + id + "/decision", p.get("manager"), Map.of("decision", "APPROVE")).andExpect(status(409));
        assertThat(pendingFor(o, p.get("deputy"), 1).get(0).get("id").asText()).isEqualTo(id);
        // cancelling the run closes the approval; a decision afterwards is refused
        ok(postJson(o.p() + "/executions/" + ex + "/cancel", o.admin()));
        assertThat(executions.findById(UUID.fromString(ex)).orElseThrow().getStatus()).isEqualTo(ExecutionStatus.CANCELLED);
        postJson(o.p() + "/approvals/" + id + "/decision", p.get("deputy"), Map.of("decision", "APPROVE")).andExpect(status(409));

        // the person who started a run can't approve it alone, unless the step allows it
        String self = publish(o, "Self", List.of(node("t", "TRIGGER_MANUAL", Map.of()),
                node("a", "APPROVAL", Map.of("title", "Self check", "approvers", List.of(o.admin().userId().toString())))), List.of(edge("t", "a", null)));
        ok(postJson(o.p() + "/workflows/" + self + "/runs", o.admin(), Map.of()));
        String sid = pendingFor(o, o.admin(), 1).get(0).get("id").asText();
        postJson(o.p() + "/approvals/" + sid + "/decision", o.admin(), Map.of("decision", "APPROVE")).andExpect(status(403));
    }

    @Test
    void simultaneousDecisionsResumeTheWorkflowExactlyOnce() throws Exception {
        Org o = org("Race", "a1:OPERATOR", "a2:OPERATOR", "a3:OPERATOR", "a4:OPERATOR");
        String conn = connector(o);
        List<String> ids = o.people().values().stream().map(s -> s.userId().toString()).toList();
        String wid = publish(o, "Race", List.of(node("t", "TRIGGER_MANUAL", Map.of()),
                node("a", "APPROVAL", Map.of("title", "Anyone", "approvers", ids, "mode", "ANY")),
                node("buy", "CALL_API", Map.of("connectorId", conn, "method", "POST", "path", "/purchase", "body", "{}"))),
                List.of(edge("t", "a", null), edge("a", "buy", "approved")));
        purchases.set(0);
        String ex = ok(postJson(o.p() + "/workflows/" + wid + "/runs", o.admin(), Map.of())).get("id").asText();
        String id = pendingFor(o, o.people().get("a1"), 1).get(0).get("id").asText();
        ExecutorService pool = Executors.newFixedThreadPool(4);
        List<Future<Integer>> f = new ArrayList<>();
        for (Session s : o.people().values()) f.add(pool.submit(() -> postJson(o.p() + "/approvals/" + id + "/decision", s, Map.of("decision", "APPROVE")).andReturn().getResponse().getStatus()));
        List<Integer> codes = new ArrayList<>();
        for (Future<Integer> x : f) codes.add(x.get(30, TimeUnit.SECONDS));
        pool.shutdown();
        assertThat(codes.stream().filter(c -> c == 200).count()).as(codes.toString()).isEqualTo(1);
        assertThat(codes.stream().filter(c -> c == 409).count()).isEqualTo(3);
        status(ex, ExecutionStatus.SUCCEEDED);
        Thread.sleep(500);
        assertThat(purchases.get()).isEqualTo(1);
    }

    @Test
    void validatorRefusesApprovalsInChatsAndWithoutApprovers() throws Exception {
        Org o = org("Validate");
        JsonNode r = ok(postJson(o.p() + "/workflows", o.admin(), Map.of("name", "Bad", "definition", Map.of(
                "nodes", List.of(node("t", "TRIGGER_MANUAL", Map.of()), node("a", "APPROVAL", Map.of("title", "x", "deadlineHours", 5000))),
                "edges", List.of(edge("t", "a", null))))));
        String issues = r.get("validation").toString();
        assertThat(issues).contains("choose the approvers or a role").contains("1 to 720 hours");
    }
}
