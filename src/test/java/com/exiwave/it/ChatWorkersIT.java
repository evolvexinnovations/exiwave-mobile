package com.exiwave.it;

import com.exiwave.connect.business.AgentKeyMaterial;
import com.exiwave.connect.business.X3dh;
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
import java.time.Instant;
import java.util.*;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * 23 Dec (workflow audit F1/F2): customer chats are answered by a pool of workers, and a step that calls an outside
 * system runs with no database transaction or business lock held. Driven by the real runtime threads — the test
 * thread never processes messages itself.
 */
class ChatWorkersIT extends AbstractIT {
    @Autowired ConnectRepositories.PlatformAdmins platformAdmins;
    @Autowired JdbcTemplate jdbc;

    static HttpServer server;
    static volatile CountDownLatch slowStarted = new CountDownLatch(1);
    static volatile CountDownLatch release = new CountDownLatch(1);

    @BeforeAll
    static void startServer() throws Exception {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.setExecutor(java.util.concurrent.Executors.newCachedThreadPool());
        server.createContext("/balance", ex -> {
            slowStarted.countDown();
            try { release.await(10, TimeUnit.SECONDS); } catch (InterruptedException ignored) { }
            byte[] b = "{\"balance\":\"Rs 1,250\"}".getBytes(StandardCharsets.UTF_8);
            ex.getResponseHeaders().add("Content-Type", "application/json");
            ex.sendResponseHeaders(200, b.length);
            ex.getResponseBody().write(b);
            ex.close();
        });
        server.start();
    }

    @AfterAll
    static void stopServer() { server.stop(0); }

    static String base() { return "http://127.0.0.1:" + server.getAddress().getPort(); }

    /** A customer app with real X3DH keys. Waiting never processes the business's queue (the runtime's workers do). */
    final class Customer {
        final Session s;
        final AgentKeyMaterial keys = AgentKeyMaterial.generate();
        final List<JsonNode> got = new ArrayList<>();
        Customer(Session s) throws Exception {
            this.s = s;
            ok(putJson("/api/v1/devices/me/keys", s, Map.of("identityKey", keys.identityKey(), "signedPrekey", keys.signedPrekey(), "oneTimePrekeys", List.of())));
        }
        void say(UUID bizUserId, String text) throws Exception {
            JsonNode bundles = ok(getAs("/api/v1/messages/keys/" + bizUserId, s)).get("devices");
            Map<String, String> per = new LinkedHashMap<>();
            String body = json.writeValueAsString(Map.of("text", text, "sentAt", Instant.now().toString()));
            for (JsonNode d : bundles) {
                X3dh.Bundle bundle = X3dh.Bundle.parse(d.get("deviceId").asText(), d.get("identityKey").asText(), d.get("signedPrekey").asText(),
                        d.path("oneTimePrekey").isTextual() ? d.get("oneTimePrekey").asText() : null, d.get("keyVersion").asInt());
                per.put(d.get("deviceId").asText(), X3dh.seal(keys.sender(), bundle, body));
            }
            ok(postJson("/api/v1/messages/direct", s, Map.of("recipientUserId", bizUserId, "clientMessageId", "c-" + UUID.randomUUID(), "contentType", "text",
                    "ciphertext", "ZTJlZQ==", "deviceCiphertexts", per)));
        }
        /** Waits until the business's replies contain {@code text}; returns the milliseconds waited. */
        long awaitText(UUID bizUserId, String text, long timeoutMs) throws Exception {
            long start = System.currentTimeMillis();
            while (System.currentTimeMillis() - start < timeoutMs) {
                JsonNode envs = ok(getAs("/api/v1/messages/sync?limit=50", s)).get("envelopes");
                List<Map<String, Object>> acks = new ArrayList<>();
                for (JsonNode e : envs) {
                    acks.add(Map.of("envelopeId", e.get("envelopeId").asText(), "state", "READ"));
                    if (!"text".equals(e.get("contentType").asText()) || !bizUserId.toString().equals(e.get("senderId").asText())) continue;
                    String plain = X3dh.open(new X3dh.ReceiverKeys(keys.ikBoxSecret(), kv -> keys.spkSecret()), e.get("ciphertext").asText());
                    got.add(json.readTree(plain));
                }
                if (!acks.isEmpty()) ok(postJson("/api/v1/messages/ack", s, Map.of("acks", acks)));
                if (got.toString().contains(text)) return System.currentTimeMillis() - start;
                Thread.sleep(50);
            }
            throw new AssertionError("no reply containing \"" + text + "\" within " + timeoutMs + " ms; got " + got);
        }
    }

    JsonNode ok(org.springframework.test.web.servlet.ResultActions r) throws Exception {
        var res = r.andReturn();
        assertThat(res.getResponse().getStatus()).as(res.getResponse().getContentAsString()).isEqualTo(200);
        return data(res);
    }

    static Map<String, Object> node(String id, String type, Map<String, Object> cfg) {
        Map<String, Object> n = new LinkedHashMap<>();
        n.put("id", id); n.put("type", type); n.put("label", id); n.put("position", Map.of("x", 0, "y", 0)); n.put("config", cfg);
        return n;
    }
    static Map<String, Object> edge(String from, String to, String port) { return Map.of("id", from + "-" + to + "-" + port, "source", from, "target", to, "sourceHandle", port); }

    record Biz(String id, UUID userId) {}

    Biz business(Session admin, String o, String name) throws Exception {
        JsonNode v = ok(postJson(o + "/business-accounts", admin, Map.of("handle", "w" + UUID.randomUUID().toString().substring(0, 8).replace("-", ""), "displayName", name + " " + UUID.randomUUID().toString().substring(0, 4))));
        return new Biz(v.get("id").asText(), UUID.fromString(v.get("userId").asText()));
    }

    @Test
    void aSlowApiInOneBusinessDoesNotDelayAnother_andTheCallHoldsNoTransaction() throws Exception {
        slowStarted = new CountDownLatch(1);
        release = new CountDownLatch(1);
        Session platform = signUp();
        platformAdmins.save(new PlatformAdmin(platform.userId(), PlatformRole.SUPER_ADMIN, null, Instant.now()));
        Session admin = signUp();
        String orgId = ok(postJson("/api/v1/admin/organizations", platform, Map.of("name", "Workers " + UUID.randomUUID().toString().substring(0, 5), "category", "BUSINESS", "adminPhoneNumber", admin.phone()))).get("id").asText();
        ok(postJson("/api/v1/connect/invitations/" + ok(getAs("/api/v1/connect/invitations", admin)).get(0).get("id").asText() + "/accept", admin));
        String o = "/api/v1/connect/orgs/" + orgId;
        Biz bank = business(admin, o, "Slow Bank"), cafe = business(admin, o, "Quick Cafe");
        String conn = ok(postJson(o + "/connectors", admin, Map.of("name", "Core banking", "type", "HTTP_API", "baseUrl", base()))).get("id").asText();

        Map<String, Object> bankFlow = Map.of("nodes", List.of(
                node("hi", "TRIGGER_GREETING", Map.of("businessAccountId", bank.id(), "entry", true)),
                node("wait", "SEND_TEXT", Map.of("text", "Let me check your balance...")),
                node("api", "CALL_API", Map.of("connectorId", conn, "method", "GET", "path", "/balance")),
                node("say", "SEND_TEXT", Map.of("text", "Your balance is {{nodes.api.output.body.balance}}")),
                node("sorry", "SEND_TEXT", Map.of("text", "Our system is busy.")),
                node("bye", "END_CONVERSATION", Map.of("text", "Anything else?"))),
                "edges", List.of(edge("hi", "wait", "out"), edge("wait", "api", "out"), edge("api", "say", "out"), edge("api", "sorry", "error"), edge("say", "bye", "out")));
        Map<String, Object> cafeFlow = Map.of("nodes", List.of(
                node("hi", "TRIGGER_GREETING", Map.of("businessAccountId", cafe.id(), "entry", true)),
                node("say", "SEND_TEXT", Map.of("text", "Hello from Quick Cafe")),
                node("bye", "END_CONVERSATION", Map.of())),
                "edges", List.of(edge("hi", "say", "out"), edge("say", "bye", "out")));
        for (Map<String, Object> def : List.of(bankFlow, cafeFlow)) {
            String wf = ok(postJson(o + "/workflows", admin, Map.of("name", "Chat " + UUID.randomUUID().toString().substring(0, 4), "definition", def))).get("workflow").get("id").asText();
            ok(postJson(o + "/workflows/" + wf + "/publish", admin, Map.of("notes", "v1")));
        }

        Customer a = new Customer(signUp()), b = new Customer(signUp());
        a.say(bank.userId(), "Hi");
        assertThat(slowStarted.await(10, TimeUnit.SECONDS)).as("the bank's API was called").isTrue();
        // the reply before the call already arrived; the call is in progress
        a.awaitText(bank.userId(), "Let me check your balance", 5000);
        assertThat(a.got.toString()).doesNotContain("Your balance");
        // while the bank's API is still answering: its chat is saved as "calling" and its lock is free (no transaction held)
        assertThat(jdbc.queryForObject("select count(*) from connect_conversation where business_account_id = ?::uuid and calling_at is not null", Integer.class, bank.id())).isEqualTo(1);
        assertThat(jdbc.queryForObject("select pg_try_advisory_xact_lock(hashtextextended(?, 0))", Boolean.class, "connect-chat:" + bank.id())).isTrue();
        // ...and another business answers at once
        b.say(cafe.userId(), "Hi");
        long cafeMs = b.awaitText(cafe.userId(), "Hello from Quick Cafe", 5000);
        assertThat(cafeMs).as("Quick Cafe waited for Slow Bank's API").isLessThan(2500);
        assertThat(a.got.toString()).doesNotContain("Your balance");   // the bank's call is still going

        release.countDown();
        a.awaitText(bank.userId(), "Your balance is Rs 1,250", 10000);
        assertThat(jdbc.queryForObject("select count(*) from connect_conversation where business_account_id = ?::uuid and calling_at is not null", Integer.class, bank.id())).isZero();
        String exec = jdbc.queryForObject("select execution_id::text from connect_conversation where business_account_id = ?::uuid", String.class, bank.id());
        assertThat(jdbc.queryForObject("select status from workflow_execution where id = ?::uuid", String.class, exec)).isEqualTo("SUCCEEDED");
        assertThat(jdbc.queryForObject("select count(*) from node_execution where execution_id = ?::uuid and node_id = 'api' and port = 'out'", Integer.class, exec)).isEqualTo(1);
    }

    @Test
    void aCallInterruptedByAServerStopIsNotRepeated_theCustomerIsAskedAgain() throws Exception {
        slowStarted = new CountDownLatch(1);
        release = new CountDownLatch(1);
        Session platform = signUp();
        platformAdmins.save(new PlatformAdmin(platform.userId(), PlatformRole.SUPER_ADMIN, null, Instant.now()));
        Session admin = signUp();
        String orgId = ok(postJson("/api/v1/admin/organizations", platform, Map.of("name", "Interrupt " + UUID.randomUUID().toString().substring(0, 5), "category", "BUSINESS", "adminPhoneNumber", admin.phone()))).get("id").asText();
        ok(postJson("/api/v1/connect/invitations/" + ok(getAs("/api/v1/connect/invitations", admin)).get(0).get("id").asText() + "/accept", admin));
        String o = "/api/v1/connect/orgs/" + orgId;
        Biz bank = business(admin, o, "Stopped Bank");
        String conn = ok(postJson(o + "/connectors", admin, Map.of("name", "Core banking", "type", "HTTP_API", "baseUrl", base()))).get("id").asText();
        Map<String, Object> flow = Map.of("nodes", List.of(
                node("hi", "TRIGGER_GREETING", Map.of("businessAccountId", bank.id(), "entry", true)),
                node("api", "CALL_API", Map.of("connectorId", conn, "method", "GET", "path", "/balance")),
                node("say", "SEND_TEXT", Map.of("text", "Your balance is {{nodes.api.output.body.balance}}"))),
                "edges", List.of(edge("hi", "api", "out"), edge("api", "say", "out")));
        String wf = ok(postJson(o + "/workflows", admin, Map.of("name", "Balance", "definition", flow))).get("workflow").get("id").asText();
        ok(postJson(o + "/workflows/" + wf + "/publish", admin, Map.of("notes", "v1")));

        Customer a = new Customer(signUp());
        a.say(bank.userId(), "Hi");
        assertThat(slowStarted.await(10, TimeUnit.SECONDS)).isTrue();
        // pretend the server stopped mid-call 5 minutes ago: the call's own result must not continue the chat
        jdbc.update("update connect_conversation set calling_at = now() - interval '5 minutes' where business_account_id = ?::uuid and calling_at is not null", bank.id());
        release.countDown();
        Thread.sleep(800);
        assertThat(a.got.toString()).doesNotContain("Your balance");
        // the customer writes again: the old chat is closed with an apology (not repeated), the new message starts afresh
        slowStarted = new CountDownLatch(1);
        release = new CountDownLatch(1);
        release.countDown();
        a.say(bank.userId(), "hello");
        a.awaitText(bank.userId(), "Please send your message again", 5000);
        a.awaitText(bank.userId(), "Your balance is Rs 1,250", 10000);
        assertThat(jdbc.queryForObject("select count(*) from workflow_execution e join connect_conversation c on c.execution_id = e.id where c.business_account_id = ?::uuid and e.error_code = 'INTERRUPTED_UNCERTAIN'", Integer.class, bank.id())).isEqualTo(1);
    }
}
