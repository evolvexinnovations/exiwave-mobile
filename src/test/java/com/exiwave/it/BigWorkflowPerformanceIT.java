package com.exiwave.it;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;

import java.util.*;
import java.util.concurrent.*;

import static org.assertj.core.api.Assertions.assertThat;

/** Very big workflows stay fast to save, check, price and run, also with many customers at once. */
class BigWorkflowPerformanceIT extends AbstractIT {
    @Test
    void aTenOptionMenuWithTwentyStepsBehindEachOption() throws Exception {
        Session owner = signUp();
        String orgId = data(postJson("/api/v1/connect/register", owner, Map.of("name", "Perf " + UUID.randomUUID().toString().substring(0, 5), "industryCode", "RETAIL", "acceptTerms", true)).andReturn()).get("id").asText();
        String bizId = data(postJson("/api/v1/connect/orgs/" + orgId + "/business-accounts", owner, Map.of("handle", "pf" + UUID.randomUUID().toString().replace("-", "").substring(0, 8),
                "displayName", "Perf Shop " + UUID.randomUUID().toString().substring(0, 6))).andReturn()).get("id").asText();
        String base = "/api/v1/connect/orgs/" + orgId;
        // 1 trigger + welcome + menu + 10 options × 20 messages + end = 214 steps
        List<Map<String, Object>> nodes = new ArrayList<>(), edges = new ArrayList<>(), options = new ArrayList<>();
        nodes.add(node("t", "TRIGGER_GREETING", Map.of("businessAccountId", bizId)));
        nodes.add(node("w", "SEND_TEXT", Map.of("text", "Welcome!")));
        edges.add(edge("t", "w", null));
        for (int o = 0; o < 10; o++) options.add(Map.of("id", "o" + o, "label", "Option " + o));
        nodes.add(node("m", "SERVICE_MENU", Map.of("title", "Pick one", "options", options)));
        edges.add(edge("w", "m", null));
        for (int o = 0; o < 10; o++) {
            String prev = "m", port = "o" + o;
            for (int k = 0; k < 20; k++) {
                String id = "o" + o + "s" + k;
                nodes.add(node(id, "SEND_TEXT", Map.of("text", "Option " + o + " step " + k)));
                edges.add(edge(prev, id, port)); prev = id; port = null;
            }
            String end = "o" + o + "e";
            nodes.add(node(end, "END_CONVERSATION", Map.of("text", "Done", "offerMenu", true)));
            edges.add(edge(prev, end, null));
        }
        Map<String, Object> def = Map.of("nodes", nodes, "edges", edges);

        long t0 = System.nanoTime();
        JsonNode created = data(postJson(base + "/workflows", owner, Map.of("name", "Big", "definition", def)).andReturn());
        long createMs = (System.nanoTime() - t0) / 1_000_000;
        String wf = created.get("workflow").get("id").asText();
        assertThat(created.toString()).doesNotContain("\"ERROR\"");

        t0 = System.nanoTime();
        JsonNode plan = data(getAs(base + "/workflows/" + wf + "/plan", owner).andReturn());
        long planMs = (System.nanoTime() - t0) / 1_000_000;
        assertThat(plan.get("steps").asInt()).isGreaterThanOrEqualTo(210);
        assertThat(plan.get("band").asText()).startsWith("WF_LARGE+");                 // 214 units → Large + extra blocks
        long expectedBlocks = (plan.get("units").asInt() - 60 + 9) / 10;
        assertThat(plan.get("band").asText()).isEqualTo("WF_LARGE+" + expectedBlocks);

        // 40 customers try it at the same time
        ExecutorService pool = Executors.newFixedThreadPool(8);
        List<Future<Long>> runs = new ArrayList<>();
        for (int i = 0; i < 40; i++) {
            int opt = i % 10;
            runs.add(pool.submit(() -> {
                long s = System.nanoTime();
                String out = data(postJson(base + "/workflows/" + wf + "/simulate", owner, Map.of("messages", List.of(Map.of("text", "Hi"), Map.of("text", String.valueOf(opt + 1))))).andReturn()).toString();
                assertThat(out).contains("Option " + opt + " step 19");
                return (System.nanoTime() - s) / 1_000_000;
            }));
        }
        List<Long> ms = new ArrayList<>();
        for (Future<Long> f : runs) ms.add(f.get(120, TimeUnit.SECONDS));
        pool.shutdown();
        Collections.sort(ms);
        long p95 = ms.get((int) Math.ceil(ms.size() * 0.95) - 1);
        System.out.printf("PERF big workflow: %d steps, create %d ms, plan %d ms, simulate p50 %d ms, p95 %d ms, max %d ms%n",
                nodes.size(), createMs, planMs, ms.get(ms.size() / 2), p95, ms.get(ms.size() - 1));
        assertThat(createMs).isLessThan(5000);
        assertThat(planMs).isLessThan(2000);
        assertThat(p95).isLessThan(5000);
    }

    @Test
    void fiveHundredStepsAreTheLimit() throws Exception {
        Session owner = signUp();
        String orgId = data(postJson("/api/v1/connect/register", owner, Map.of("name", "Max " + UUID.randomUUID().toString().substring(0, 5), "industryCode", "RETAIL", "acceptTerms", true)).andReturn()).get("id").asText();
        for (int size : new int[]{500, 501}) {
            List<Map<String, Object>> nodes = new ArrayList<>(), edges = new ArrayList<>();
            nodes.add(node("t", "TRIGGER_MANUAL", Map.of()));
            String prev = "t";
            for (int k = 1; k < size; k++) { nodes.add(node("s" + k, "TRANSFORM", Map.of("set", Map.of("n", String.valueOf(k))))); edges.add(edge(prev, "s" + k, null)); prev = "s" + k; }
            long t0 = System.nanoTime();
            JsonNode r = data(postJson("/api/v1/connect/orgs/" + orgId + "/workflows", owner, Map.of("name", "Max " + size, "definition", Map.of("nodes", nodes, "edges", edges))).andReturn());
            System.out.printf("PERF %d steps saved and checked in %d ms%n", size, (System.nanoTime() - t0) / 1_000_000);
            assertThat(r.toString().contains("at most 500 nodes")).as(size + " steps").isEqualTo(size > 500);
        }
    }

    @Test
    void aLongChainWithoutAPauseStopsSafely() throws Exception {
        Session owner = signUp();
        String orgId = data(postJson("/api/v1/connect/register", owner, Map.of("name", "Chain " + UUID.randomUUID().toString().substring(0, 5), "industryCode", "RETAIL", "acceptTerms", true)).andReturn()).get("id").asText();
        String base = "/api/v1/connect/orgs/" + orgId;
        List<Map<String, Object>> nodes = new ArrayList<>(List.of(node("t", "TRIGGER_GREETING", Map.of()))), edges = new ArrayList<>();
        String prev = "t";
        for (int k = 0; k < 80; k++) { nodes.add(node("s" + k, "SEND_TEXT", Map.of("text", "line " + k))); edges.add(edge(prev, "s" + k, null)); prev = "s" + k; }
        String wf = data(postJson(base + "/workflows", owner, Map.of("name", "Chain", "definition", Map.of("nodes", nodes, "edges", edges))).andReturn()).get("workflow").get("id").asText();
        String out = data(postJson(base + "/workflows/" + wf + "/simulate", owner, Map.of("messages", List.of(Map.of("text", "Hi")))).andReturn()).toString();
        System.out.println("PERF 80-step chain without a pause: " + (out.contains("line 79") ? "ran to the end" : "stopped at the per-message step limit"));
        assertThat(out).contains("line 0");
    }

    private static Map<String, Object> node(String id, String type, Map<String, Object> cfg) {
        Map<String, Object> n = new LinkedHashMap<>(); n.put("id", id); n.put("type", type); n.put("label", id); n.put("config", cfg); return n;
    }
    private static Map<String, Object> edge(String s, String t, String port) {
        Map<String, Object> e = new LinkedHashMap<>(); e.put("id", "e-" + s + "-" + t); e.put("source", s); e.put("target", t); e.put("sourceHandle", port); return e;
    }
}
