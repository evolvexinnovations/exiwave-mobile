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

import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;

/** 23 Dec (workflow audit F6): Simulate chat can run read-only lookups for real; writes and messages are only previewed. */
class SimulatorLiveIT extends AbstractIT {
    @Autowired ConnectRepositories.PlatformAdmins platformAdmins;
    static HttpServer server;
    static final AtomicInteger gets = new AtomicInteger(), posts = new AtomicInteger();

    @BeforeAll
    static void start() throws Exception {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/", ex -> {
            if ("POST".equals(ex.getRequestMethod())) posts.incrementAndGet(); else gets.incrementAndGet();
            byte[] b = "{\"balance\":\"Rs 900\"}".getBytes(StandardCharsets.UTF_8);
            ex.getResponseHeaders().add("Content-Type", "application/json");
            ex.sendResponseHeaders(200, b.length); ex.getResponseBody().write(b); ex.close();
        });
        server.start();
    }
    @AfterAll static void stop() { server.stop(0); }

    JsonNode ok(org.springframework.test.web.servlet.ResultActions r) throws Exception {
        var res = r.andReturn();
        assertThat(res.getResponse().getStatus()).as(res.getResponse().getContentAsString()).isEqualTo(200);
        return data(res);
    }
    static Map<String, Object> node(String id, String type, Map<String, Object> cfg) {
        Map<String, Object> n = new LinkedHashMap<>(); n.put("id", id); n.put("type", type); n.put("label", id); n.put("position", Map.of("x", 0, "y", 0)); n.put("config", cfg); return n;
    }
    static Map<String, Object> edge(String f, String t, String p) { return Map.of("id", f + "-" + t, "source", f, "target", t, "sourceHandle", p); }

    @Test
    void liveLookupsShowTheRealAnswer_writesAndMessagesAreOnlyPreviewed() throws Exception {
        Session platform = signUp();
        platformAdmins.save(new PlatformAdmin(platform.userId(), PlatformRole.SUPER_ADMIN, null, Instant.now()));
        Session admin = signUp(), viewer = signUp();
        String orgId = ok(postJson("/api/v1/admin/organizations", platform, Map.of("name", "Sim Live " + UUID.randomUUID().toString().substring(0, 5), "category", "BUSINESS", "adminPhoneNumber", admin.phone()))).get("id").asText();
        ok(postJson("/api/v1/connect/invitations/" + ok(getAs("/api/v1/connect/invitations", admin)).get(0).get("id").asText() + "/accept", admin));
        String o = "/api/v1/connect/orgs/" + orgId;
        ok(postJson(o + "/invitations", admin, Map.of("phoneNumber", viewer.phone(), "role", "VIEWER")));
        ok(postJson("/api/v1/connect/invitations/" + ok(getAs("/api/v1/connect/invitations", viewer)).get(0).get("id").asText() + "/accept", viewer));
        String biz = ok(postJson(o + "/business-accounts", admin, Map.of("handle", "sl" + UUID.randomUUID().toString().substring(0, 6), "displayName", "Sim Live " + UUID.randomUUID().toString().substring(0, 4)))).get("id").asText();
        String conn = ok(postJson(o + "/connectors", admin, Map.of("name", "Core", "type", "HTTP_API", "baseUrl", "http://127.0.0.1:" + server.getAddress().getPort()))).get("id").asText();
        Map<String, Object> def = Map.of("nodes", List.of(
                node("hi", "TRIGGER_GREETING", Map.of("businessAccountId", biz)),
                node("bal", "CALL_API", Map.of("connectorId", conn, "method", "GET", "path", "/balance")),
                node("save", "CALL_API", Map.of("connectorId", conn, "method", "POST", "path", "/visits", "body", "{\"v\":1}")),
                node("mail", "SEND_EMAIL", Map.of("to", "owner@example.com", "subject", "Balance asked", "body", "Balance was {{nodes.bal.output.body.balance}}")),
                node("say", "SEND_TEXT", Map.of("text", "Your balance is {{nodes.bal.output.body.balance}}"))),
                "edges", List.of(edge("hi", "bal", "out"), edge("bal", "save", "out"), edge("save", "mail", "out"), edge("mail", "say", "out")));
        String wf = ok(postJson(o + "/workflows", admin, Map.of("name", "Balance", "definition", def))).get("workflow").get("id").asText();
        String sim = o + "/workflows/" + wf + "/simulate";

        // default: nothing is called; placeholders show where the answer goes
        JsonNode a = ok(postJson(sim, admin, Map.of("messages", List.of(Map.of("text", "Hi")))));
        assertThat(a.get("transcript").toString()).contains("Your balance is ‹balance›").contains("Email preview (not sent)");
        assertThat(gets.get() + posts.get()).isZero();

        // live lookups: the GET is really made; the POST is not (it writes); the email is previewed, never sent
        JsonNode b = ok(postJson(sim, admin, Map.of("messages", List.of(Map.of("text", "Hi")), "liveLookups", true)));
        String t = b.get("transcript").toString();
        assertThat(t).contains("Your balance is Rs 900").contains("Checked your system for real (read-only)").contains("to owner@example.com").contains("Balance was Rs 900");
        assertThat(gets.get()).isEqualTo(1);
        assertThat(posts.get()).isZero();

        // someone who can only view workflows can't make live calls
        assertThat(postJson(sim, viewer, Map.of("messages", List.of(Map.of("text", "Hi")), "liveLookups", true)).andReturn().getResponse().getStatus()).isEqualTo(403);
        assertThat(gets.get()).isEqualTo(1);
    }
}
