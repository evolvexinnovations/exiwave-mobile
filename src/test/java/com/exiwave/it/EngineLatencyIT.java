package com.exiwave.it;

import com.exiwave.connect.domain.ConnectEnums.PlatformRole;
import com.exiwave.connect.domain.ConnectRepositories;
import com.exiwave.connect.domain.PlatformAdmin;
import com.exiwave.connect.domain.WorkflowExecution;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.context.TestPropertySource;

import java.time.Duration;
import java.time.Instant;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

/**
 * Measures queue-to-finish latency of background executions with the PRODUCTION engine settings
 * (2 workers, 1 s poll), the way the 4 Nov console test did: 40 runs of a small workflow fired at once.
 * Prints p50 / p95 / max so before/after numbers come from the same test.
 */
@TestPropertySource(properties = {"exiwave.connect.engine.poll-interval=PT1S", "exiwave.connect.engine.workers=2"})
class EngineLatencyIT extends AbstractIT {
    @Autowired ConnectRepositories.PlatformAdmins platformAdmins;
    @Autowired ConnectRepositories.Executions executions;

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

    static Map<String, Object> edge(String from, String to) {
        return Map.of("id", from + "-" + to, "source", from, "target", to);
    }

    @Test
    void queueToFinishLatency() throws Exception {
        Session platform = signUp();
        platformAdmins.save(new PlatformAdmin(platform.userId(), PlatformRole.SUPER_ADMIN, null, Instant.now()));
        Session admin = signUp();
        String orgId = ok(postJson("/api/v1/admin/organizations", platform, Map.of("name", "Latency " + UUID.randomUUID().toString().substring(0, 6),
                "category", "GOVERNMENT", "adminPhoneNumber", admin.phone()))).get("id").asText();
        JsonNode inv = ok(getAs("/api/v1/connect/invitations", admin));
        ok(postJson("/api/v1/connect/invitations/" + inv.get(0).get("id").asText() + "/accept", admin));
        String p = "/api/v1/connect/orgs/" + orgId;

        List<Map<String, Object>> nodes = new ArrayList<>(List.of(node("t", "TRIGGER_MANUAL", Map.of())));
        List<Map<String, Object>> edges = new ArrayList<>();
        String prev = "t";
        for (int i = 0; i < 5; i++) {
            nodes.add(node("s" + i, "TRANSFORM", Map.of("set", Map.of("k" + i, "v" + i))));
            edges.add(edge(prev, "s" + i));
            prev = "s" + i;
        }
        String wid = ok(postJson(p + "/workflows", admin, Map.of("name", "Latency", "definition", Map.of("nodes", nodes, "edges", edges)))).get("workflow").get("id").asText();
        ok(postJson(p + "/workflows/" + wid + "/publish", admin, Map.of()));

        Thread.sleep(1500); // let the scheduler settle
        int n = 40;
        List<String> ids = new ArrayList<>();
        for (int i = 0; i < n; i++) ids.add(ok(postJson(p + "/workflows/" + wid + "/runs", admin, Map.of())).get("id").asText());
        await().atMost(Duration.ofSeconds(120)).pollInterval(Duration.ofMillis(200)).until(() ->
                ids.stream().allMatch(id -> executions.findById(UUID.fromString(id)).map(e -> e.getStatus().terminal()).orElse(false)));

        List<Long> lat = new ArrayList<>();
        List<Long> run = new ArrayList<>();
        for (String id : ids) {
            WorkflowExecution e = executions.findById(UUID.fromString(id)).orElseThrow();
            assertThat(e.getStatus().name()).isEqualTo("SUCCEEDED");
            lat.add(Duration.between(e.getCreatedAt(), e.getFinishedAt()).toMillis());
            run.add(Duration.between(e.getStartedAt(), e.getFinishedAt()).toMillis());
        }
        Collections.sort(lat);
        long p50 = lat.get(n / 2), p95 = lat.get((int) Math.ceil(n * 0.95) - 1), max = lat.get(n - 1);
        Collections.sort(run);
        System.out.println("ENGINE-LATENCY runs=" + n + " p50=" + p50 + "ms p95=" + p95 + "ms max=" + max + "ms; execution only p50=" + run.get(n / 2) + "ms max=" + run.get(n - 1) + "ms");
        // measured before the change with the same settings: p50 9731 ms, p95 17495 ms (at most 2 starts per poll second)
        assertThat(p95).as("p95 queue-to-finish").isLessThan(3000);

        // a single run on an idle engine starts at once instead of at the next poll
        Thread.sleep(1200);
        String one = ok(postJson(p + "/workflows/" + wid + "/runs", admin, Map.of())).get("id").asText();
        await().atMost(Duration.ofSeconds(10)).pollInterval(Duration.ofMillis(20)).until(() -> executions.findById(UUID.fromString(one)).map(e -> e.getStatus().terminal()).orElse(false));
        WorkflowExecution e1 = executions.findById(UUID.fromString(one)).orElseThrow();
        long single = Duration.between(e1.getCreatedAt(), e1.getFinishedAt()).toMillis();
        System.out.println("ENGINE-LATENCY single run " + single + "ms");
        assertThat(single).isLessThan(800);
    }
}
