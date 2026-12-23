package com.exiwave.it;

import com.exiwave.connect.domain.ConnectEnums.PlatformRole;
import com.exiwave.connect.domain.ConnectRepositories;
import com.exiwave.connect.domain.PlatformAdmin;
import com.fasterxml.jackson.databind.JsonNode;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.CopyOnWriteArrayList;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

/** 23 Dec (workflow audit F7/F8): Wait, Do at the same time, Payment Link / Check Payment, Photo / File. */
class NewStepsIT extends AbstractIT {
    @Autowired ConnectRepositories.PlatformAdmins platformAdmins;
    @Autowired JdbcTemplate jdbc;
    static HttpServer razorpay;
    static final List<String> created = new CopyOnWriteArrayList<>();

    /** A stand-in for Razorpay's Payment Links API (request and answer shapes from razorpay.com/docs/api/payments/payment-links). */
    @BeforeAll
    static void start() throws Exception {
        razorpay = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        razorpay.createContext("/v1/payment_links", ex -> {
            String body;
            int code = 200;
            if ("POST".equals(ex.getRequestMethod())) {
                String req = new String(ex.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
                created.add(req);
                body = req.contains("\"amount\":49900") ? "{\"id\":\"plink_Abc123\",\"short_url\":\"https://rzp.io/i/Abc123\",\"status\":\"created\",\"amount\":49900}"
                        : "{\"error\":{\"code\":\"BAD_REQUEST_ERROR\",\"description\":\"amount mismatch\"}}";
                if (!req.contains("\"amount\":49900")) code = 400;
            } else body = ex.getRequestURI().getPath().endsWith("plink_Abc123") ? "{\"id\":\"plink_Abc123\",\"status\":\"paid\",\"amount_paid\":49900}" : "{\"id\":\"x\",\"status\":\"created\"}";
            byte[] b = body.getBytes(StandardCharsets.UTF_8);
            ex.getResponseHeaders().add("Content-Type", "application/json");
            ex.sendResponseHeaders(code, b.length); ex.getResponseBody().write(b); ex.close();
        });
        razorpay.start();
    }
    @AfterAll static void stop() { razorpay.stop(0); }

    JsonNode ok(org.springframework.test.web.servlet.ResultActions r) throws Exception {
        var res = r.andReturn();
        assertThat(res.getResponse().getStatus()).as(res.getResponse().getContentAsString()).isEqualTo(200);
        return data(res);
    }
    static Map<String, Object> node(String id, String type, Map<String, Object> cfg) {
        Map<String, Object> n = new LinkedHashMap<>(); n.put("id", id); n.put("type", type); n.put("label", id); n.put("position", Map.of("x", 0, "y", 0)); n.put("config", cfg); return n;
    }
    static Map<String, Object> edge(String f, String t, String p) {
        Map<String, Object> e = new HashMap<>(); e.put("id", f + "-" + t + "-" + p); e.put("source", f); e.put("target", t); e.put("sourceHandle", p); return e;
    }

    record Org(String p, Session admin, String id) {}
    Org org(String name) throws Exception {
        Session platform = signUp();
        platformAdmins.save(new PlatformAdmin(platform.userId(), PlatformRole.SUPER_ADMIN, null, Instant.now()));
        Session admin = signUp();
        String orgId = ok(postJson("/api/v1/admin/organizations", platform, Map.of("name", name + " " + UUID.randomUUID().toString().substring(0, 5), "category", "BUSINESS", "adminPhoneNumber", admin.phone()))).get("id").asText();
        ok(postJson("/api/v1/connect/invitations/" + ok(getAs("/api/v1/connect/invitations", admin)).get(0).get("id").asText() + "/accept", admin));
        return new Org("/api/v1/connect/orgs/" + orgId, admin, orgId);
    }
    String publish(Org o, Map<String, Object> def) throws Exception {
        String wf = ok(postJson(o.p() + "/workflows", o.admin(), Map.of("name", "W " + UUID.randomUUID().toString().substring(0, 4), "definition", def))).get("workflow").get("id").asText();
        ok(postJson(o.p() + "/workflows/" + wf + "/publish", o.admin(), Map.of("notes", "v1")));
        return wf;
    }
    JsonNode finished(Org o, String ex) {
        JsonNode[] out = new JsonNode[1];
        await().atMost(Duration.ofSeconds(30)).pollInterval(Duration.ofMillis(150)).until(() -> {
            out[0] = data(getAs(o.p() + "/executions/" + ex, o.admin()).andReturn());
            String st = out[0].get("execution").get("status").asText();
            return !st.equals("QUEUED") && !st.equals("RUNNING");
        });
        return out[0];
    }

    @Test
    void waitParksTheRun_withNothingHeld_andContinuesWhenTheTimeComes() throws Exception {
        Org o = org("Wait Co");
        String wf = publish(o, Map.of("nodes", List.of(node("t", "TRIGGER_MANUAL", Map.of()), node("w", "WAIT", Map.of("amount", 2, "unit", "DAYS")),
                node("x", "TRANSFORM", Map.of("set", Map.of("reminded", "yes")))), "edges", List.of(edge("t", "w", null), edge("w", "x", null))));
        String ex = ok(postJson(o.p() + "/workflows/" + wf + "/runs", o.admin(), Map.of())).get("id").asText();
        // parked: queued for 2 days, no worker claim
        await().atMost(Duration.ofSeconds(15)).until(() -> jdbc.queryForObject("select status = 'QUEUED' and resume_at > now() + interval '47 hours' and claimed_by is null from workflow_execution where id = ?::uuid", Boolean.class, ex));
        Thread.sleep(1500);
        assertThat(jdbc.queryForObject("select status from workflow_execution where id = ?::uuid", String.class, ex)).isEqualTo("QUEUED");
        // its time comes
        jdbc.update("update workflow_execution set resume_at = now() where id = ?::uuid", ex);
        JsonNode d = finished(o, ex);
        assertThat(d.get("execution").get("status").asText()).isEqualTo("SUCCEEDED");
        assertThat(d.toString()).contains("waitedUntil").contains("reminded");
        // validator: Wait isn't allowed in a chat, and must be 1 minute – 30 days
        String biz = ok(postJson(o.p() + "/business-accounts", o.admin(), Map.of("handle", "wt" + UUID.randomUUID().toString().substring(0, 6), "displayName", "Wait Biz " + UUID.randomUUID().toString().substring(0, 4)))).get("id").asText();
        JsonNode bad = ok(postJson(o.p() + "/workflows", o.admin(), Map.of("name", "chat wait", "definition", Map.of("nodes", List.of(node("g", "TRIGGER_GREETING", Map.of("businessAccountId", biz)),
                node("w", "WAIT", Map.of("amount", 40, "unit", "DAYS"))), "edges", List.of(edge("g", "w", "out"))))));
        assertThat(bad.get("validation").toString()).contains("can't be used there").contains("between 1 minute and 30 days");
    }

    @Test
    void doAtTheSameTime_runsTheStepsTogether_andWaitsForAll() throws Exception {
        Org o = org("Parallel Co");
        String slow = ok(postJson(o.p() + "/connectors", o.admin(), Map.of("name", "Slow", "type", "SANDBOX", "config", Map.of("latencyMs", 1200)))).get("id").asText();
        Map<String, Object> def = Map.of("nodes", List.of(node("t", "TRIGGER_MANUAL", Map.of()), node("p", "PARALLEL", Map.of()),
                node("a", "CALL_API", Map.of("connectorId", slow, "method", "GET", "path", "/a")),
                node("b", "CALL_API", Map.of("connectorId", slow, "method", "GET", "path", "/b")),
                node("c", "CALL_API", Map.of("connectorId", slow, "method", "GET", "path", "/c")),
                node("after", "TRANSFORM", Map.of("set", Map.of("all", "done")))),
                "edges", List.of(edge("t", "p", null), edge("p", "a", "each"), edge("p", "b", "each"), edge("p", "c", "each"), edge("p", "after", "done")));
        String wf = publish(o, def);
        String ex = ok(postJson(o.p() + "/workflows/" + wf + "/runs", o.admin(), Map.of())).get("id").asText();
        JsonNode d = finished(o, ex);
        assertThat(d.get("execution").get("status").asText()).as(d.toString()).isEqualTo("SUCCEEDED");
        long ms = d.get("execution").get("durationMs").asLong();
        assertThat(ms).as("3 × 1.2 s steps ran one after another").isLessThan(3000);
        List<String> ran = new ArrayList<>();
        for (JsonNode n : d.get("nodes")) ran.add(n.get("nodeId").asText() + ":" + n.get("port").asText());
        assertThat(ran).contains("a:out", "b:out", "c:out", "p:done", "after:out");

        // one fails → the Parallel step takes 'error' (connected) after all finished
        String dead = ok(postJson(o.p() + "/connectors", o.admin(), Map.of("name", "Down", "type", "HTTP_API", "baseUrl", "http://127.0.0.1:1"))).get("id").asText();
        Map<String, Object> def2 = Map.of("nodes", List.of(node("t", "TRIGGER_MANUAL", Map.of()), node("p", "PARALLEL", Map.of()),
                node("a", "CALL_API", Map.of("connectorId", slow, "method", "GET")), node("b", "CALL_API", Map.of("connectorId", dead, "method", "GET")),
                node("fix", "CREATE_REVIEW_TASK", Map.of("title", "Check the failed step"))),
                "edges", List.of(edge("t", "p", null), edge("p", "a", "each"), edge("p", "b", "each"), edge("p", "fix", "error")));
        String ex2 = ok(postJson(o.p() + "/workflows/" + publish(o, def2) + "/runs", o.admin(), Map.of())).get("id").asText();
        JsonNode d2 = finished(o, ex2);
        assertThat(d2.get("execution").get("status").asText()).isEqualTo("SUCCEEDED");
        assertThat(d2.toString()).contains("\"port\":\"error\"").contains("1 of 2 steps failed");
        // validator: steps under 'Each' can't continue on their own, and only action steps
        JsonNode bad = ok(postJson(o.p() + "/workflows", o.admin(), Map.of("name", "bad", "definition", Map.of("nodes", List.of(node("t", "TRIGGER_MANUAL", Map.of()), node("p", "PARALLEL", Map.of()),
                node("a", "CALL_API", Map.of("connectorId", slow, "method", "GET")), node("x", "CONDITION", Map.of("conditions", List.of())), node("z", "TRANSFORM", Map.of())),
                "edges", List.of(edge("t", "p", null), edge("p", "a", "each"), edge("p", "x", "each"), edge("a", "z", null))))));
        assertThat(bad.get("validation").toString()).contains("only action steps").contains("connect what comes next to 'All done'");
    }

    @Test
    void paymentLink_createsInTheBusinessesRazorpay_andCheckPaymentReadsIt() throws Exception {
        Org o = org("Pay Co");
        String rzp = ok(postJson(o.p() + "/connectors", o.admin(), Map.of("name", "Razorpay", "type", "HTTP_API", "baseUrl", "http://127.0.0.1:" + razorpay.getAddress().getPort() + "/v1"))).get("id").asText();
        Map<String, Object> def = Map.of("nodes", List.of(node("t", "TRIGGER_MANUAL", Map.of()),
                node("pay", "PAYMENT_LINK", Map.of("connectorId", rzp, "amount", "{{input.amount}}", "description", "Order {{input.order}}")),
                node("chk", "PAYMENT_STATUS", Map.of("connectorId", rzp, "linkId", "{{nodes.pay.output.id}}")),
                node("yes", "TRANSFORM", Map.of("set", Map.of("paid", "true")))),
                "edges", List.of(edge("t", "pay", null), edge("pay", "chk", "out"), edge("chk", "yes", "paid")));
        String wf = publish(o, def);
        String ex = ok(postJson(o.p() + "/workflows/" + wf + "/runs", o.admin(), Map.of("input", Map.of("amount", "₹499", "order", "A-17")))).get("id").asText();
        JsonNode d = finished(o, ex);
        assertThat(d.get("execution").get("status").asText()).as(d.toString()).isEqualTo("SUCCEEDED");
        assertThat(d.toString()).contains("https://rzp.io/i/Abc123").contains("₹499").contains("\"port\":\"paid\"");
        assertThat(created).hasSize(1);
        assertThat(created.get(0)).contains("\"amount\":49900").contains("\"currency\":\"INR\"").contains("Order A-17").contains("\"reference_id\"").doesNotContain("contact");
        // validator: amount must be at least ₹1
        JsonNode bad = ok(postJson(o.p() + "/workflows", o.admin(), Map.of("name", "bad", "definition", Map.of("nodes", List.of(node("t", "TRIGGER_MANUAL", Map.of()),
                node("pay", "PAYMENT_LINK", Map.of("connectorId", rzp, "amount", "0.5", "description", "x"))), "edges", List.of(edge("t", "pay", null))))));
        assertThat(bad.get("validation").toString()).contains("at least ₹1");
    }
}
