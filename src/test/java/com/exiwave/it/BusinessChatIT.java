package com.exiwave.it;

import com.exiwave.connect.business.AgentKeyMaterial;
import com.exiwave.connect.business.X3dh;
import com.exiwave.connect.conversation.BusinessChatRuntime;
import com.exiwave.connect.domain.ConnectEnums.PlatformRole;
import com.exiwave.connect.domain.ConnectRepositories;
import com.exiwave.connect.domain.PlatformAdmin;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

import java.time.Instant;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Milestone 3, end to end with real cryptography: a customer client (Java X3DH, byte-compatible with the apps)
 * messages a business account; the hosted agent decrypts, runs the published conversation workflow and answers with
 * sealed replies the customer opens. Covers routing, menus, version pinning, rollback, handoff to a person and back,
 * the reply window for customers who only accept contacts, and what is (not) stored.
 */
@org.springframework.context.annotation.Import(BusinessChatIT.Pushes.class)
class BusinessChatIT extends AbstractIT {
    /** Collects push requests from every thread (chat replies are handled off the request thread). */
    static class Pushes {
        final List<com.exiwave.common.events.DomainEvents.PushRequested> seen = new java.util.concurrent.CopyOnWriteArrayList<>();
        @org.springframework.context.event.EventListener void on(com.exiwave.common.events.DomainEvents.PushRequested e) { seen.add(e); }
        java.util.stream.Stream<com.exiwave.common.events.DomainEvents.PushRequested> stream(Class<?> ignored) { return seen.stream(); }
    }
    @Autowired Pushes appEvents;
    @Autowired com.exiwave.connect.conversation.HandoffAlerts handoffAlerts;
    @Autowired ConnectRepositories.PlatformAdmins platformAdmins;
    @Autowired BusinessChatRuntime runtime;
    @Autowired JdbcTemplate jdbc;

    /** A customer app: one device with real X3DH keys. */
    final class Customer {
        final Session s;
        final AgentKeyMaterial keys = AgentKeyMaterial.generate();
        Customer(Session s) throws Exception {
            this.s = s;
            ok(putJson("/api/v1/devices/me/keys", s, Map.of("identityKey", keys.identityKey(), "signedPrekey", keys.signedPrekey(), "oneTimePrekeys", List.of())));
        }

        void send(UUID bizUserId, Map<String, Object> body) throws Exception {
            JsonNode bundles = ok(getAs("/api/v1/messages/keys/" + bizUserId, s)).get("devices");
            Map<String, String> per = new LinkedHashMap<>();
            Map<String, Object> b = new LinkedHashMap<>(body);
            b.put("sentAt", Instant.now().toString());
            for (JsonNode d : bundles) {
                X3dh.Bundle bundle = X3dh.Bundle.parse(d.get("deviceId").asText(), d.get("identityKey").asText(), d.get("signedPrekey").asText(),
                        d.path("oneTimePrekey").isTextual() ? d.get("oneTimePrekey").asText() : null, d.get("keyVersion").asInt());
                per.put(d.get("deviceId").asText(), X3dh.seal(keys.sender(), bundle, json.writeValueAsString(b)));
            }
            ok(postJson("/api/v1/messages/direct", s, Map.of("recipientUserId", bizUserId, "clientMessageId", "c-" + UUID.randomUUID(), "contentType", "text",
                    "ciphertext", "ZTJlZQ==", "deviceCiphertexts", per)));
        }

        void say(UUID biz, String text) throws Exception { send(biz, Map.of("text", text)); }

        void tap(UUID biz, String id, String token) throws Exception {
            Map<String, Object> sel = new LinkedHashMap<>();
            sel.put("id", id);
            if (token != null) sel.put("token", token);
            send(biz, Map.of("kind", "bselect", "text", id, "bselect", sel));
        }

        /** Waits for at least {@code n} messages from the business, decrypts and acknowledges them. */
        List<JsonNode> await(UUID bizAccountId, UUID bizUserId, int n) throws Exception {
            List<JsonNode> got = new ArrayList<>();
            long until = System.currentTimeMillis() + 15_000;
            while (System.currentTimeMillis() < until) {
                runtime.drain(bizAccountId);
                JsonNode envs = ok(getAs("/api/v1/messages/sync?limit=50", s)).get("envelopes");
                List<Map<String, Object>> acks = new ArrayList<>();
                for (JsonNode e : envs) {
                    acks.add(Map.of("envelopeId", e.get("envelopeId").asText(), "state", "READ"));
                    if (!"text".equals(e.get("contentType").asText()) || !bizUserId.toString().equals(e.get("senderId").asText())) continue;
                    String plain = X3dh.open(new X3dh.ReceiverKeys(keys.ikBoxSecret(), kv -> keys.spkSecret()), e.get("ciphertext").asText());
                    assertThat(plain).as("business reply must open with the customer's keys").isNotNull();
                    got.add(json.readTree(plain));
                }
                if (!acks.isEmpty()) ok(postJson("/api/v1/messages/ack", s, Map.of("acks", acks)));
                if (got.size() >= n) break;
                Thread.sleep(150);
            }
            got.sort(Comparator.comparing(j -> j.get("sentAt").asText()));
            return got;
        }

        /** Nothing arrives within a short wait. */
        List<JsonNode> quiet(UUID bizAccountId, UUID bizUserId) throws Exception {
            runtime.drain(bizAccountId);
            Thread.sleep(600);
            runtime.drain(bizAccountId);
            List<JsonNode> got = new ArrayList<>();
            for (JsonNode e : ok(getAs("/api/v1/messages/sync?limit=50", s)).get("envelopes"))
                if ("text".equals(e.get("contentType").asText()) && bizUserId.toString().equals(e.get("senderId").asText())) got.add(e);
            return got;
        }
    }

    JsonNode ok(org.springframework.test.web.servlet.ResultActions r) throws Exception {
        var res = r.andReturn();
        assertThat(res.getResponse().getStatus()).as(res.getResponse().getContentAsString()).isEqualTo(200);
        return data(res);
    }
    int code(org.springframework.test.web.servlet.ResultActions r) throws Exception { return r.andReturn().getResponse().getStatus(); }

    static Map<String, Object> node(String id, String type, Map<String, Object> cfg) {
        Map<String, Object> n = new LinkedHashMap<>();
        n.put("id", id); n.put("type", type); n.put("label", id); n.put("position", Map.of("x", 0, "y", 0)); n.put("config", cfg);
        return n;
    }
    static Map<String, Object> edge(String from, String to, String port) { return Map.of("id", from + "-" + to, "source", from, "target", to, "sourceHandle", port); }

    static Map<String, Object> shopFlow(String biz, String welcome) {
        return Map.of("nodes", List.of(
                node("greet", "TRIGGER_GREETING", Map.of("businessAccountId", biz, "entry", true)),
                node("welcome", "SEND_TEXT", Map.of("text", welcome)),
                node("menu", "SERVICE_MENU", Map.of("title", "What would you like to do?", "options", List.of(Map.of("id", "shop", "label", "Shop Products"), Map.of("id", "help", "label", "Talk to a person")))),
                node("plist", "PRODUCT_LIST", Map.of("category", "men")),
                node("details", "PRODUCT_DETAILS", Map.of("showLink", true)),
                node("bye", "END_CONVERSATION", Map.of("offerMenu", true, "text", "Anything else?")),
                node("hand", "HANDOFF", Map.of("title", "Customer wants a person", "priority", "HIGH"))),
                "edges", List.of(edge("greet", "welcome", "out"), edge("welcome", "menu", "out"), edge("menu", "plist", "shop"), edge("plist", "details", "selected"),
                        edge("details", "bye", "out"), edge("menu", "hand", "help")));
    }

    static List<String> kinds(List<JsonNode> msgs) {
        List<String> k = new ArrayList<>();
        msgs.forEach(m -> k.add(m.path("kind").asText("text")));
        return k;
    }

    static JsonNode ofKind(List<JsonNode> msgs, String kind) {
        return msgs.stream().filter(m -> kind.equals(m.path("kind").asText())).findFirst().orElseThrow(() -> new AssertionError("no " + kind + " in " + msgs));
    }

    @Test
    void customerChatsWithABusiness_endToEndEncrypted_pinnedVersions_handoffAndBack() throws Exception {
        Session platform = signUp();
        platformAdmins.save(new PlatformAdmin(platform.userId(), PlatformRole.SUPER_ADMIN, null, Instant.now()));
        Session admin = signUp();
        String orgId = ok(postJson("/api/v1/admin/organizations", platform, Map.of("name", "Chat Shop " + UUID.randomUUID().toString().substring(0, 5), "category", "BUSINESS", "adminPhoneNumber", admin.phone()))).get("id").asText();
        ok(postJson("/api/v1/connect/invitations/" + ok(getAs("/api/v1/connect/invitations", admin)).get(0).get("id").asText() + "/accept", admin));
        String o = "/api/v1/connect/orgs/" + orgId;
        ok(patchJson(o, admin, Map.of("profile", Map.of("allowedLinkDomains", List.of("shop.example")))));
        String shopName = "Chat Shop " + UUID.randomUUID().toString().substring(0, 5);
        JsonNode bizView = ok(postJson(o + "/business-accounts", admin, Map.of("handle", "chat" + UUID.randomUUID().toString().substring(0, 6), "displayName", shopName)));
        String biz = bizView.get("id").asText();
        UUID bizId = UUID.fromString(biz);
        UUID bizUser = UUID.fromString(bizView.get("userId").asText());
        ok(postJson(o + "/catalog/items", admin, Map.of("type", "PRODUCT", "name", "Linen Shirt", "category", "Men", "priceMinor", 149900, "currency", "INR", "url", "https://shop.example/p/1", "status", "PUBLISHED", "actionType", "OPEN_URL")));

        String wf = ok(postJson(o + "/workflows", admin, Map.of("name", "Welcome", "definition", shopFlow(biz, "Welcome to {{business.name}}, {{customer.name}}!")))).get("workflow").get("id").asText();
        JsonNode v1 = ok(postJson(o + "/workflows/" + wf + "/publish", admin, Map.of("notes", "v1")));
        String v1Id = v1.get("workflow").path("currentVersionId").asText(null);

        // The customer only accepts messages from contacts: the business may still answer because the customer wrote first.
        Customer c = new Customer(signUp());
        ok(patchJson("/api/v1/privacy/policy", c.s, Map.of("messageBase", "CONTACTS_ONLY")));

        // ---- 1. "Hi" → disclosure (first contact only) + welcome + main menu
        c.say(bizUser, "Hi");
        List<JsonNode> r1 = c.await(bizId, bizUser, 3);
        assertThat(kinds(r1)).containsExactly("text", "text", "bmenu");
        assertThat(r1.get(0).get("text").asText()).contains("automated assistant").contains(shopName);
        assertThat(r1.get(1).get("text").asText()).startsWith("Welcome to " + shopName + ",");
        JsonNode menu = ofKind(r1, "bmenu");
        assertThat(menu.get("bmenu").get("items")).hasSize(2);
        assertThat(menu.get("text").asText()).contains("1. Shop Products");       // numbered fallback for old clients
        String token = menu.get("bmenu").get("token").asText();

        JsonNode conv = ok(getAs(o + "/conversations", admin)).get("items").get(0);
        assertThat(conv.get("status").asText()).isEqualTo("ACTIVE");
        assertThat(conv.get("versionNo").asInt()).isEqualTo(1);
        assertThat(conv.get("customer").path("phoneHint").isTextual()).isFalse();      // staff never see the customer's number
        String execId = conv.get("executionId").asText();
        assertThat(ok(getAs(o + "/executions/" + execId, admin)).toString()).contains("WAITING_INPUT");

        // ---- 2. tap "Shop" → product list from the published catalog
        c.tap(bizUser, "shop", token);
        List<JsonNode> r2 = c.await(bizId, bizUser, 1);
        JsonNode products = ofKind(r2, "bproducts");
        assertThat(products.get("bproducts").get("items")).hasSize(1);
        assertThat(products.get("bproducts").get("items").get(0).get("name").asText()).isEqualTo("Linen Shirt");

        // a tap on the OLD menu is not acted on: the current list is shown again
        c.tap(bizUser, "help", token);
        List<JsonNode> stale = c.await(bizId, bizUser, 2);
        assertThat(stale.get(0).get("text").asText()).contains("expired");
        String productToken = ofKind(stale, "bproducts").get("bproducts").get("token").asText();

        // ---- 3. a new version is published while the customer is mid-chat: the chat stays on v1
        ok(putJson(o + "/workflows/" + wf + "/draft", admin, Map.of("definition", shopFlow(biz, "Hello again from v2!"))));
        ok(postJson(o + "/workflows/" + wf + "/publish", admin, Map.of("notes", "v2")));
        c.tap(bizUser, ofKind(stale, "bproducts").get("bproducts").get("items").get(0).get("id").asText(), productToken);
        List<JsonNode> r3 = c.await(bizId, bizUser, 2);
        assertThat(kinds(r3)).containsExactly("bcard", "bbuttons");
        assertThat(r3.get(0).get("bcard").get("url").asText()).isEqualTo("https://shop.example/p/1");
        assertThat(ok(getAs(o + "/executions/" + execId, admin)).toString()).contains("SUCCEEDED");

        // new chats use v2 …
        c.say(bizUser, "hello");
        List<JsonNode> r4 = c.await(bizId, bizUser, 2);
        assertThat(r4.get(0).get("text").asText()).isEqualTo("Hello again from v2!");      // no second disclosure
        // … typing "menu" restarts from the entry workflow, rollback makes v1 live again
        String v1Version = null;
        for (JsonNode v : ok(getAs(o + "/workflows/" + wf + "/versions", admin))) if (v.get("versionNo").asInt() == 1) v1Version = v.get("id").asText();
        if (v1Version == null) v1Version = v1Id;
        ok(postJson(o + "/workflows/" + wf + "/versions/" + v1Version + "/rollback", admin));
        c.say(bizUser, "menu");
        List<JsonNode> r5 = c.await(bizId, bizUser, 2);
        assertThat(r5.get(0).get("text").asText()).startsWith("Welcome to " + shopName);
        String menuToken = ofKind(r5, "bmenu").get("bmenu").get("token").asText();

        // ---- 4. handoff to a person; the bot goes quiet; staff read and answer; closing hands back to the bot
        c.tap(bizUser, "help", menuToken);
        List<JsonNode> r6 = c.await(bizId, bizUser, 1);
        assertThat(r6.get(0).get("text").asText()).contains("member of our team");
        JsonNode handed = ok(getAs(o + "/conversations?status=HANDOFF", admin)).get("items").get(0);
        String convId = handed.get("id").asText();
        assertThat(handed.path("handoffTaskId").isTextual()).isTrue();
        JsonNode taskList = ok(getAs(o + "/tasks?status=OPEN", admin)).get("items");
        assertThat(taskList.toString()).contains("Customer wants a person");

        // the team's phones hear "Customer waiting" right away — without what the customer wrote
        java.util.function.Supplier<List<com.exiwave.common.events.DomainEvents.PushRequested>> alerts = () -> appEvents.stream(com.exiwave.common.events.DomainEvents.PushRequested.class)
                .filter(e -> e.type().equals("business.handoff") && convId.equals(e.data().get("conversationId"))).toList();
        assertThat(alerts.get()).anySatisfy(e -> {
            assertThat(e.userId()).isEqualTo(admin.userId());
            assertThat(e.data().get("reminder")).isEqualTo("false");
            assertThat(e.data().get("url")).endsWith("#/connect/" + orgId + "/conversations/" + convId);
            assertThat(e.data().values().toString()).doesNotContain("parcel");
        });
        assertThat(alerts.get().stream().map(com.exiwave.common.events.DomainEvents.PushRequested::userId)).doesNotContain(bizUser);
        // nobody answered for 15 minutes: one reminder, never two
        jdbc.update("update connect_conversation set handoff_at = now() - interval '20 minutes', last_outbound_at = now() - interval '20 minutes' where id = ?::uuid", convId);
        handoffAlerts.remind();
        handoffAlerts.remind();
        assertThat(alerts.get().stream().filter(e -> "true".equals(e.data().get("reminder"))).count()).isEqualTo(1);

        c.say(bizUser, "My parcel 4471 is late");
        assertThat(c.quiet(bizId, bizUser)).isEmpty();
        JsonNode detail = ok(getAs(o + "/conversations/" + convId, admin));
        assertThat(detail.get("canReply").asBoolean()).isTrue();
        assertThat(detail.get("messages").get(0).get("text").asText()).isEqualTo("My parcel 4471 is late");
        // tapping an old Main menu while a person has the chat: a short explanation instead of silence
        c.tap(bizUser, "__menu", menuToken);
        assertThat(c.await(bizId, bizUser, 1).get(0).get("text").asText()).contains("menu is paused").contains("end chat");

        ok(postJson(o + "/conversations/" + convId + "/reply", admin, Map.of("text", "Sorry about that — it ships today.")));
        // once the team has replied there is no reminder
        jdbc.update("update connect_conversation set handoff_at = now() - interval '30 minutes', handoff_reminded_at = null where id = ?::uuid", convId);
        long before = alerts.get().size();
        handoffAlerts.remind();
        assertThat(alerts.get()).hasSize((int) before);
        List<JsonNode> r7 = c.await(bizId, bizUser, 1);
        assertThat(r7.get(0).get("text").asText()).isEqualTo("Sorry about that — it ships today.");

        ok(postJson(o + "/conversations/" + convId + "/close", admin, Map.of("message", "Closing this chat. Say Hi any time!")));
        assertThat(c.await(bizId, bizUser, 1).get(0).get("text").asText()).startsWith("Closing this chat");
        assertThat(ok(getAs(o + "/tasks?status=OPEN", admin)).get("items")).isEmpty();
        c.say(bizUser, "Hi");
        assertThat(kinds(c.await(bizId, bizUser, 2))).containsExactly("text", "bmenu");

        // ---- 5. not understood with no chat waiting → fallback with a Main menu button; tapping it opens the menu
        ok(postJson(o + "/executions/" + ok(getAs(o + "/conversations?status=ACTIVE", admin)).get("items").get(0).get("executionId").asText() + "/cancel", admin));
        c.say(bizUser, "what are your opening hours?");
        List<JsonNode> r8 = c.await(bizId, bizUser, 1);
        JsonNode fb = ofKind(r8, "bbuttons");
        assertThat(fb.get("bbuttons").get("buttons").get(0).get("id").asText()).isEqualTo("__menu");
        c.tap(bizUser, "__menu", fb.get("bbuttons").get("token").asText());
        assertThat(kinds(c.await(bizId, bizUser, 2))).containsExactly("text", "bmenu");

        // ---- 6. what is stored: run history has step names and branches, never what the customer wrote
        String history = ok(getAs(o + "/executions/" + execId, admin)).toString();
        assertThat(history).doesNotContain("Linen").doesNotContain("Hi\"");
        String all = String.join("\n", jdbc.queryForList("select coalesce(input,'') || coalesce(output,'') from workflow_execution where org_id = ?::uuid", String.class, orgId))
                + String.join("\n", jdbc.queryForList("select coalesce(n.output,'') from node_execution n join workflow_execution e on e.id = n.execution_id where e.org_id = ?::uuid", String.class, orgId))
                + String.join("\n", jdbc.queryForList("select coalesce(state_enc,'') from connect_conversation where org_id = ?::uuid", String.class, orgId))
                + String.join("\n", jdbc.queryForList("select body_enc from connect_conversation_message m join connect_conversation c on c.id = m.conversation_id where c.org_id = ?::uuid", String.class, orgId));
        assertThat(all).doesNotContain("parcel 4471").doesNotContain("opening hours").doesNotContain("ships today");

        // ---- 7. chats can't be replayed as batch runs; only org members see conversations
        assertThat(code(postJson(o + "/executions/" + execId + "/retry", admin))).isIn(400, 409);
        assertThat(code(getAs(o + "/conversations", c.s))).isIn(403, 404);
        assertThat(ok(getAs(o + "/conversations/counts", admin)).get("active").asLong()).isEqualTo(1);

        // ---- 8. the app can tell a business chat from a person's (header, notice, menus)
        JsonNode who = ok(getAs("/api/v1/businesses/by-user/" + bizUser, c.s));
        assertThat(who.get("displayName").asText()).isEqualTo(shopName);
        assertThat(who.get("available").asBoolean()).isTrue();
        assertThat(who.get("verified").asBoolean()).isFalse();
        assertThat(code(getAs("/api/v1/businesses/by-user/" + admin.userId(), c.s))).isEqualTo(404);
    }

    @Test
    void pausedBusinessDoesNotAnswer_andBlockedCustomersGetNothing() throws Exception {
        Session platform = signUp();
        platformAdmins.save(new PlatformAdmin(platform.userId(), PlatformRole.SUPER_ADMIN, null, Instant.now()));
        Session admin = signUp();
        String orgId = ok(postJson("/api/v1/admin/organizations", platform, Map.of("name", "Quiet Shop " + UUID.randomUUID().toString().substring(0, 5), "category", "BUSINESS", "adminPhoneNumber", admin.phone()))).get("id").asText();
        ok(postJson("/api/v1/connect/invitations/" + ok(getAs("/api/v1/connect/invitations", admin)).get(0).get("id").asText() + "/accept", admin));
        String o = "/api/v1/connect/orgs/" + orgId;
        JsonNode bizView = ok(postJson(o + "/business-accounts", admin, Map.of("handle", "quiet" + UUID.randomUUID().toString().substring(0, 6), "displayName", "Quiet Shop " + UUID.randomUUID().toString().substring(0, 5))));
        String biz = bizView.get("id").asText();
        UUID bizId = UUID.fromString(biz);
        UUID bizUser = UUID.fromString(bizView.get("userId").asText());
        String wf = ok(postJson(o + "/workflows", admin, Map.of("name", "Welcome", "definition", shopFlow(biz, "Hi!")))).get("workflow").get("id").asText();
        ok(postJson(o + "/workflows/" + wf + "/publish", admin, Map.of()));

        Customer c = new Customer(signUp());
        ok(patchJson(o + "/business-accounts/" + biz, admin, Map.of("status", "PAUSED")));
        c.say(bizUser, "Hi");
        assertThat(c.quiet(bizId, bizUser)).isEmpty();
        assertThat(ok(getAs(o + "/conversations", admin)).get("items")).isEmpty();

        ok(patchJson(o + "/business-accounts/" + biz, admin, Map.of("status", "ACTIVE")));
        // a customer who blocks the business can neither write to it nor be written to
        ok(putJson("/api/v1/contacts/blocks/" + bizUser, c.s, Map.of()));
        assertThat(code(getAs("/api/v1/messages/keys/" + bizUser, c.s))).isEqualTo(403);
        assertThat(c.quiet(bizId, bizUser)).isEmpty();
    }
}
