package com.exiwave.it;

import com.exiwave.common.events.DomainEvents;
import com.exiwave.connect.business.AgentKeyMaterial;
import com.exiwave.connect.business.X3dh;
import com.exiwave.connect.conversation.BusinessChatRuntime;
import com.exiwave.connect.domain.ConnectEnums.PlatformRole;
import com.exiwave.connect.domain.ConnectRepositories;
import com.exiwave.connect.domain.PlatformAdmin;
import com.exiwave.connect.inbox.InboxService;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

import java.time.Duration;
import java.time.Instant;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

/**
 * G6 team inbox end to end against real PostgreSQL + Redis, with real customer chats handed to the team: departments,
 * department access, assignment rules, ownership on reply, tags, private notes (never reach the customer), SLA clocks and
 * breaches with automatic escalation, manual escalation, availability, the manager workspace, search and filters,
 * history, live frames and tenant isolation.
 */
class InboxIT extends AbstractIT {
    @Autowired ConnectRepositories.PlatformAdmins platformAdmins;
    @Autowired BusinessChatRuntime runtime;
    @Autowired InboxService inbox;
    @Autowired JdbcTemplate jdbcT;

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

        /** Everything the business sent this customer so far (decrypted). */
        List<String> received(UUID bizAccountId, UUID bizUserId, int atLeast) throws Exception {
            List<String> got = new ArrayList<>();
            long until = System.currentTimeMillis() + 15_000;
            while (System.currentTimeMillis() < until) {
                runtime.drain(bizAccountId);
                JsonNode envs = ok(getAs("/api/v1/messages/sync?limit=50", s)).get("envelopes");
                List<Map<String, Object>> acks = new ArrayList<>();
                for (JsonNode e : envs) {
                    acks.add(Map.of("envelopeId", e.get("envelopeId").asText(), "state", "READ"));
                    if (!bizUserId.toString().equals(e.get("senderId").asText())) continue;
                    got.add(X3dh.open(new X3dh.ReceiverKeys(keys.ikBoxSecret(), kv -> keys.spkSecret()), e.get("ciphertext").asText()));
                }
                if (!acks.isEmpty()) ok(postJson("/api/v1/messages/ack", s, Map.of("acks", acks)));
                if (got.size() >= atLeast) break;
                Thread.sleep(150);
            }
            return got;
        }
    }

    JsonNode ok(org.springframework.test.web.servlet.ResultActions r) throws Exception {
        var res = r.andReturn();
        assertThat(res.getResponse().getStatus()).as(res.getResponse().getContentAsString()).isEqualTo(200);
        return data(res);
    }
    int code(org.springframework.test.web.servlet.ResultActions r) throws Exception { return r.andReturn().getResponse().getStatus(); }

    Session member(String o, Session admin, String role) throws Exception {
        Session s = signUp();
        ok(postJson(o + "/invitations", admin, Map.of("phoneNumber", s.phone(), "role", role)));
        ok(postJson("/api/v1/connect/invitations/" + ok(getAs("/api/v1/connect/invitations", s)).get(0).get("id").asText() + "/accept", s));
        return s;
    }

    static List<String> ids(JsonNode page) {
        List<String> out = new ArrayList<>();
        page.get("items").forEach(i -> out.add(i.get("id").asText()));
        return out;
    }

    @Test
    void teamInbox_endToEnd() throws Exception {
        Session platform = signUp();
        platformAdmins.save(new PlatformAdmin(platform.userId(), PlatformRole.SUPER_ADMIN, null, Instant.now()));
        Session admin = signUp();
        String sfx = UUID.randomUUID().toString().substring(0, 5);
        String orgId = ok(postJson("/api/v1/admin/organizations", platform, Map.of("name", "Inbox Shop " + sfx, "category", "BUSINESS", "adminPhoneNumber", admin.phone()))).get("id").asText();
        ok(postJson("/api/v1/connect/invitations/" + ok(getAs("/api/v1/connect/invitations", admin)).get(0).get("id").asText() + "/accept", admin));
        String o = "/api/v1/connect/orgs/" + orgId;
        String in = o + "/inbox";
        Session lead = member(o, admin, "SUPPORT_AGENT"), agent1 = member(o, admin, "SUPPORT_AGENT"), agent2 = member(o, admin, "SUPPORT_AGENT"),
                viewer = member(o, admin, "VIEWER");
        JsonNode biz = ok(postJson(o + "/business-accounts", admin, Map.of("handle", "inbox" + sfx, "displayName", "Inbox Shop " + sfx)));
        UUID bizId = UUID.fromString(biz.get("id").asText()), bizUser = UUID.fromString(biz.get("userId").asText());
        String item = ok(postJson(o + "/catalog/items", admin, Map.of("type", "PRODUCT", "name", "Cotton Saree", "priceMinor", 89900, "currency", "INR", "status", "PUBLISHED"))).get("id").asText();

        // ---- settings first (24/7, UTC) so the SLA arithmetic below is exact; validation
        assertThat(code(putJson(in + "/settings", admin, Map.of("days", "MON,TUE", "startTime", "09:00", "endTime", "18:00", "timeZone", "Mars/Base",
                "firstResponseMins", 30, "resolutionMins", 480, "escalateOnBreach", true)))).isEqualTo(400);
        assertThat(code(putJson(in + "/settings", agent1, Map.of("days", "MON", "startTime", "09:00", "endTime", "18:00", "timeZone", "UTC",
                "firstResponseMins", 30, "resolutionMins", 480, "escalateOnBreach", true)))).isEqualTo(403);
        JsonNode st = ok(putJson(in + "/settings", admin, Map.of("days", "MON,TUE,WED,THU,FRI,SAT,SUN", "startTime", "00:00", "endTime", "24:00", "timeZone", "UTC",
                "firstResponseMins", 30, "resolutionMins", 240, "escalateOnBreach", true)));
        assertThat(st.get("resolutionMins").asInt()).isEqualTo(240);

        // ---- three customers ask; each chat is handed to the team
        String[] names = {"Asha Raman " + sfx, "Bilal Khan " + sfx, "Chitra Iyer " + sfx};
        List<Customer> cs = new ArrayList<>();
        for (String n : names) {
            Customer c = new Customer(signUp());
            jdbcT.update("update app_user set display_name = ? where id = ?", n, c.s.userId());
            c.send(bizUser, Map.of("kind", "bask", "text", "Is this in stock?", "bask", Map.of("id", item)));
            c.received(bizId, bizUser, 3);
            cs.add(c);
        }
        JsonNode open = ok(getAs(in + "?view=open", admin));
        assertThat(open.get("totalItems").asInt()).isEqualTo(3);
        Map<String, String> conv = new HashMap<>();
        open.get("items").forEach(i -> conv.put(i.get("customer").get("displayName").asText().substring(0, 1), i.get("id").asText()));
        String a = conv.get("A"), b = conv.get("B"), c3 = conv.get("C");
        // SLA clocks start at the handover (after commit) — 30 / 240 working minutes later
        await().atMost(Duration.ofSeconds(10)).until(() -> jdbcT.queryForObject("select count(*) from connect_conversation where org_id = ?::uuid and sla_first_due_at is not null", Long.class, orgId) == 3);
        Long mins = jdbcT.queryForObject("select extract(epoch from sla_first_due_at - handoff_at)::bigint / 60 from connect_conversation where id = ?::uuid", Long.class, a);
        assertThat(mins).isEqualTo(30);
        JsonNode counts = ok(getAs(in + "/counts", admin));
        assertThat(counts.get("unassigned").asInt()).isEqualTo(3);
        assertThat(counts.get("waiting").asInt()).isEqualTo(3);
        assertThat(counts.get("mine").asInt()).isZero();

        // ---- departments: defaults, custom, duplicates, admins only
        JsonNode depts = ok(postJson(in + "/departments/defaults", admin, Map.of()));
        assertThat(depts.size()).isEqualTo(5);
        ok(postJson(in + "/departments/defaults", admin, Map.of()));   // idempotent
        assertThat(code(postJson(in + "/departments", agent1, Map.of("name", "VIP")))).isEqualTo(403);
        depts = ok(postJson(in + "/departments", admin, Map.of("name", "VIP Desk", "firstResponseMins", 10)));
        assertThat(depts.size()).isEqualTo(6);
        assertThat(code(postJson(in + "/departments", admin, Map.of("name", "support")))).isEqualTo(409);
        assertThat(code(postJson(in + "/departments", admin, Map.of("name", "Ghosts", "memberIds", List.of(viewer.userId()))))).isEqualTo(400);   // a viewer can't answer chats
        Map<String, String> dept = new HashMap<>();
        depts.forEach(d -> dept.put(d.get("name").asText(), d.get("id").asText()));
        ok(putJson(in + "/departments/" + dept.get("Support"), admin, Map.of("name", "Support", "firstResponseMins", 15, "resolutionMins", 120,
                "leadUserId", lead.userId(), "memberIds", List.of(agent1.userId()))));

        // ---- department access: chat A goes to Support; agent2 and the viewer (not in it) can't see it anywhere
        JsonNode da = ok(postJson(in + "/conversations/" + a + "/department", admin, Map.of("departmentId", dept.get("Support"))));
        assertThat(da.get("item").get("department").get("name").asText()).isEqualTo("Support");
        Long newMins = jdbcT.queryForObject("select extract(epoch from sla_first_due_at - handoff_at)::bigint / 60 from connect_conversation where id = ?::uuid", Long.class, a);
        assertThat(newMins).as("department target replaces the org default").isEqualTo(15);
        assertThat(code(getAs(in + "/conversations/" + a, agent2))).isEqualTo(404);
        assertThat(code(getAs(o + "/conversations/" + a, agent2))).isEqualTo(404);
        assertThat(code(getAs(in + "/conversations/" + a, viewer))).isEqualTo(404);
        assertThat(ids(ok(getAs(in + "?view=open", agent2)))).doesNotContain(a).contains(b, c3);
        assertThat(ids(ok(getAs(o + "/conversations?status=HANDOFF", agent2)))).doesNotContain(a);
        assertThat(ids(ok(getAs(in + "?view=open", agent1)))).contains(a, b, c3);
        ok(getAs(in + "/conversations/" + a, lead));

        // ---- assignment rules
        assertThat(code(postJson(in + "/conversations/" + b + "/assign", agent2, Map.of("userId", agent1.userId())))).isEqualTo(403);   // agents can't assign others
        ok(postJson(in + "/conversations/" + b + "/assign", agent2, Map.of("userId", agent2.userId())));                                 // take a free chat
        assertThat(code(postJson(in + "/conversations/" + b + "/assign", agent1, Map.of("userId", agent1.userId())))).isEqualTo(403);   // already owned
        assertThat(code(postJson(in + "/conversations/" + a + "/assign", admin, Map.of("userId", agent2.userId())))).isEqualTo(400);    // not in Support
        assertThat(code(postJson(in + "/conversations/" + a + "/assign", admin, Map.of("userId", viewer.userId())))).isEqualTo(400);    // can't answer chats
        assertThat(code(postJson(in + "/conversations/" + a + "/assign", admin, Map.of("userId", cs.get(0).s.userId())))).isEqualTo(400);  // not a member
        assertThat(code(postJson(in + "/conversations/" + c3 + "/assign", viewer, Map.of("userId", viewer.userId())))).isEqualTo(403);
        ok(postJson(in + "/conversations/" + a + "/assign", lead, Map.of("userId", agent1.userId(), "note", "VIP customer")));               // the lead assigns in their department
        assertThat(ok(getAs(in + "/counts", agent1)).get("mine").asInt()).isEqualTo(1);
        assertThat(PushCapture.SEEN).anySatisfy(p -> {
            assertThat(p.userId()).isEqualTo(agent1.userId());
            assertThat(p.type()).isEqualTo("connect.inbox");
            assertThat(p.data().get("conversationId")).isEqualTo(a);
        });
        ok(postJson(in + "/conversations/" + a + "/assign", agent1, Map.of()));                         // release own
        ok(postJson(in + "/conversations/" + a + "/assign", admin, Map.of("userId", agent1.userId()))); // manager reassigns

        // ---- ownership on reply: only the owner (or a manager) answers an owned chat; the first reply stops the clock
        assertThat(code(postJson(o + "/conversations/" + b + "/reply", agent1, Map.of("text", "Hi from agent 1")))).isEqualTo(409);
        ok(postJson(o + "/conversations/" + b + "/reply", agent2, Map.of("text", "Yes, it's in stock.")));
        JsonNode bd = ok(getAs(in + "/conversations/" + b, agent2));
        assertThat(bd.get("item").get("sla").get("firstResponseAt").isTextual()).isTrue();
        assertThat(bd.get("item").get("waiting").asBoolean()).isFalse();
        assertThat(ids(ok(getAs(in + "?view=waiting", admin)))).doesNotContain(b).contains(a, c3);

        // ---- tags: admins define, agents apply/remove, filter; foreign tags rejected
        assertThat(code(postJson(in + "/tags", agent1, Map.of("name", "VIP")))).isEqualTo(403);
        JsonNode tags = ok(postJson(in + "/tags", admin, Map.of("name", "VIP", "color", "amber")));
        tags = ok(postJson(in + "/tags", admin, Map.of("name", "Refund", "color", "red")));
        assertThat(code(postJson(in + "/tags", admin, Map.of("name", "vip")))).isEqualTo(409);
        assertThat(code(postJson(in + "/tags", admin, Map.of("name", "Odd", "color", "neon")))).isEqualTo(400);
        Map<String, String> tag = new HashMap<>();
        tags.forEach(t -> tag.put(t.get("name").asText(), t.get("id").asText()));
        ok(putJson(in + "/conversations/" + a + "/tags", agent1, Map.of("tagIds", List.of(tag.get("VIP"), tag.get("Refund")))));
        JsonNode at = ok(putJson(in + "/conversations/" + a + "/tags", agent1, Map.of("tagIds", List.of(tag.get("VIP")))));
        assertThat(at.get("item").get("tags").size()).isEqualTo(1);
        assertThat(ids(ok(getAs(in + "?view=all&tagId=" + tag.get("VIP"), admin)))).containsExactly(a);
        assertThat(ok(getAs(in + "?view=all&tagId=" + tag.get("Refund"), admin)).get("totalItems").asInt()).isZero();
        ok(putJson(in + "/tags/" + tag.get("Refund"), admin, Map.of("name", "Refunds", "color", "red")));

        // ---- private notes: team only, encrypted at rest, never in the transcript, never sent to the customer
        String secret = "Internal: offer 10% goodwill " + sfx;
        assertThat(code(postJson(in + "/conversations/" + a + "/notes", viewer, Map.of("text", "x")))).isEqualTo(403);
        assertThat(code(postJson(in + "/conversations/" + a + "/notes", agent1, Map.of("text", " ")))).isEqualTo(400);
        JsonNode nd = ok(postJson(in + "/conversations/" + a + "/notes", agent1, Map.of("text", secret)));
        assertThat(nd.get("notes").get(0).get("text").asText()).isEqualTo(secret);
        assertThat(nd.get("notes").get(0).get("author").get("userId").asText()).isEqualTo(agent1.userId().toString());
        assertThat(nd.get("notes").get(0).get("at").isTextual()).isTrue();
        assertThat(jdbcT.queryForObject("select body_enc from connect_conversation_note where conversation_id = ?::uuid", String.class, a)).doesNotContain("goodwill");
        ok(postJson(o + "/conversations/" + a + "/reply", agent1, Map.of("text", "Thanks for waiting!")));
        assertThat(ok(getAs(o + "/conversations/" + a, agent1)).toString()).doesNotContain("goodwill");
        List<String> toCustomer = cs.get(0).received(bizId, bizUser, 1);
        assertThat(String.join("\n", toCustomer)).contains("Thanks for waiting").doesNotContain("goodwill");
        assertThat(jdbcT.queryForObject("select count(*) from audit_event where target_id = ? and action = 'CONVERSATION_NOTE_ADDED'", Long.class, a)).isEqualTo(1);

        // ---- search and filters
        assertThat(ids(ok(getAs(in + "?view=all&q=bilal", admin)))).containsExactly(b);
        String phoneDigits = cs.get(2).s.phone().substring(cs.get(2).s.phone().length() - 7);
        assertThat(ids(ok(getAs(in + "?view=all&q=" + phoneDigits, admin)))).containsExactly(c3);
        assertThat(ids(ok(getAs(in + "?view=all&agentId=" + agent2.userId(), admin)))).containsExactly(b);
        assertThat(ids(ok(getAs(in + "?view=all&departmentId=" + dept.get("Support"), admin)))).containsExactly(a);
        assertThat(ok(getAs(in + "?view=all&status=HANDOFF&from=" + Instant.now().minus(Duration.ofHours(1)) + "&to=" + Instant.now().plusSeconds(60), admin)).get("totalItems").asInt()).isEqualTo(3);
        assertThat(ok(getAs(in + "?view=all&from=" + Instant.now().plus(Duration.ofHours(1)), admin)).get("totalItems").asInt()).isZero();
        assertThat(code(getAs(in + "?view=bogus", admin))).isEqualTo(400);

        // ---- SLA breach: recorded once, the owner and managers are alerted, the chat escalates automatically
        jdbcT.update("update connect_conversation set sla_first_due_at = now() - interval '1 minute' where id = ?::uuid", c3);
        inbox.sweepOnce();
        inbox.sweepOnce();
        assertThat(jdbcT.queryForObject("select count(*) from connect_conversation_event where conversation_id = ?::uuid and kind = 'SLA_BREACHED'", Long.class, c3)).isEqualTo(1);
        assertThat(ids(ok(getAs(in + "?view=breached", admin)))).containsExactly(c3);
        assertThat(ids(ok(getAs(in + "?view=escalated", admin)))).containsExactly(c3);
        JsonNode c3d = ok(getAs(in + "/conversations/" + c3, admin));
        assertThat(c3d.get("item").get("sla").get("firstOverdue").asBoolean()).isTrue();
        assertThat(PushCapture.SEEN).anySatisfy(p -> {
            assertThat(p.userId()).isEqualTo(admin.userId());
            assertThat(p.dedupeKey()).contains(c3).contains("breach:first");
        });

        // ---- manual escalation needs a reason, once; only managers/leads clear it
        assertThat(code(postJson(in + "/conversations/" + b + "/escalate", agent2, Map.of("reason", "")))).isEqualTo(400);
        JsonNode be = ok(postJson(in + "/conversations/" + b + "/escalate", agent2, Map.of("reason", "Wants a refund over limit")));
        assertThat(be.get("item").get("priority").asText()).isEqualTo("HIGH");
        assertThat(code(postJson(in + "/conversations/" + b + "/escalate", agent2, Map.of("reason", "again")))).isEqualTo(409);
        assertThat(code(deleteAs(in + "/conversations/" + b + "/escalate", agent2))).isEqualTo(403);
        ok(deleteAs(in + "/conversations/" + b + "/escalate", admin));
        assertThat(code(postJson(in + "/conversations/" + b + "/priority", agent2, Map.of("priority", "SOON")))).isEqualTo(400);
        ok(postJson(in + "/conversations/" + b + "/priority", agent2, Map.of("priority", "URGENT")));

        // ---- availability + manager workspace
        assertThat(code(putJson(in + "/me/status", agent2, Map.of("status", "SLEEPING")))).isEqualTo(400);
        ok(putJson(in + "/me/status", agent2, Map.of("status", "AWAY")));
        assertThat(ok(getAs(in + "/me/status", agent2)).get("status").asText()).isEqualTo("AWAY");
        assertThat(code(getAs(in + "/team", agent2))).isEqualTo(403);
        JsonNode team = ok(getAs(in + "/team", admin));
        assertThat(team.get("open").asInt()).isEqualTo(3);
        assertThat(team.get("unassigned").asInt()).isEqualTo(1);
        assertThat(team.get("breached").asInt()).isEqualTo(1);
        JsonNode a2 = null;
        for (JsonNode ag : team.get("agents")) if (ag.get("user").get("userId").asText().equals(agent2.userId().toString())) a2 = ag;
        assertThat(a2).isNotNull();
        assertThat(a2.get("status").asText()).isEqualTo("AWAY");
        assertThat(a2.get("open").asInt()).isEqualTo(1);
        assertThat(team.get("byDepartment").get("Support").asInt()).isEqualTo(1);
        JsonNode leadView = ok(getAs(in + "/team", lead));
        assertThat(leadView.get("open").asInt()).as("a lead sees their department only").isEqualTo(1);

        // ---- history (append-only) and audit
        JsonNode hist = ok(getAs(in + "/conversations/" + a, admin)).get("history");
        Set<String> kinds = new HashSet<>();
        hist.forEach(h -> kinds.add(h.get("kind").asText()));
        assertThat(kinds).contains("DEPARTMENT", "ASSIGNED", "UNASSIGNED", "TAGS", "NOTE", "FIRST_RESPONSE");
        assertThat(hist.toString()).contains("VIP customer").doesNotContain("goodwill");
        assertThat(jdbcT.queryForObject("select count(*) from audit_event where target_id = ? and action = 'CONVERSATION_ASSIGNED'", Long.class, a)).isGreaterThanOrEqualTo(3);

        // ---- live updates went out over the realtime socket path (ids only)
        assertThat(PushCapture.FRAMES).anySatisfy(f -> {
            assertThat(f.type()).isEqualTo("connect.inbox");
            assertThat(f.userId()).isEqualTo(viewer.userId());
            @SuppressWarnings("unchecked") Map<String, Object> d = (Map<String, Object>) f.payload();
            assertThat(d.get("conversationId")).isEqualTo(b);
            assertThat(d.toString()).doesNotContain("refund");
        });

        // ---- tenant isolation: another organization's admin sees nothing of ours
        Session otherAdmin = signUp();
        String otherOrg = ok(postJson("/api/v1/admin/organizations", platform, Map.of("name", "Other " + sfx, "category", "BUSINESS", "adminPhoneNumber", otherAdmin.phone()))).get("id").asText();
        ok(postJson("/api/v1/connect/invitations/" + ok(getAs("/api/v1/connect/invitations", otherAdmin)).get(0).get("id").asText() + "/accept", otherAdmin));
        String oi = "/api/v1/connect/orgs/" + otherOrg + "/inbox";
        assertThat(code(getAs(oi + "/conversations/" + a, otherAdmin))).isEqualTo(404);
        assertThat(code(postJson(oi + "/conversations/" + a + "/assign", otherAdmin, Map.of("userId", otherAdmin.userId())))).isEqualTo(404);
        assertThat(code(putJson(oi + "/conversations/" + a + "/tags", otherAdmin, Map.of("tagIds", List.of())))).isEqualTo(404);
        assertThat(ok(getAs(oi + "?view=all", otherAdmin)).get("totalItems").asInt()).isZero();
        assertThat(code(getAs(in + "?view=all", otherAdmin))).isIn(403, 404);
        String otherTag = ok(postJson(oi + "/tags", otherAdmin, Map.of("name", "Theirs"))).get(0).get("id").asText();
        assertThat(code(putJson(in + "/conversations/" + a + "/tags", agent1, Map.of("tagIds", List.of(otherTag))))).isEqualTo(400);
        assertThat(code(postJson(in + "/conversations/" + a + "/department", admin, Map.of("departmentId", ok(getAs(oi + "/departments", otherAdmin)).size() == 0
                ? ok(postJson(oi + "/departments", otherAdmin, Map.of("name", "X"))).get(0).get("id").asText() : "")))).isEqualTo(400);

        // ---- resolve: closing moves the chat to Resolved; deleting a department leaves its chats with none
        ok(postJson(o + "/conversations/" + a + "/close", agent1, Map.of()));
        assertThat(ids(ok(getAs(in + "?view=resolved", admin)))).contains(a);
        assertThat(code(postJson(in + "/conversations/" + a + "/assign", admin, Map.of("userId", agent1.userId())))).isEqualTo(409);
        ok(deleteAs(in + "/departments/" + dept.get("Support"), admin));
        assertThat(ok(getAs(in + "/conversations/" + a, agent2)).get("item").path("department").isTextual()).isFalse();
        // ---- G11 analytics over the same real data (nothing estimated; revenue explicitly unavailable)
        String an = o + "/analytics";
        JsonNode r = ok(getAs(an + "?granularity=day", admin));
        assertThat(r.get("conversations").get("started").asInt()).isEqualTo(3);
        assertThat(r.get("conversations").get("handedOver").asInt()).isEqualTo(3);
        assertThat(r.get("conversations").get("handoverRate").asDouble()).isEqualTo(100.0);
        assertThat(r.get("conversations").get("shopInquiries").asInt()).isEqualTo(3);
        int startedSum = 0;
        for (JsonNode pt : r.get("conversations").get("trend")) startedSum += pt.get("values").get("started").asInt();
        assertThat(startedSum).isEqualTo(3);
        assertThat(r.get("conversations").get("trend").size()).as("every day of the 30-day range, quiet days as zero").isBetween(30, 32);
        assertThat(r.get("support").get("expired").asInt()).isZero();
        JsonNode sup = r.get("support");
        assertThat(sup.get("handedOver").asInt()).isEqualTo(3);
        assertThat(sup.get("resolved").asInt()).isEqualTo(1);
        assertThat(sup.get("open").asInt()).isEqualTo(2);
        assertThat(sup.get("firstResponseBreaches").asInt()).isEqualTo(1);
        assertThat(sup.get("escalations").asInt()).isEqualTo(1);   // c3 automatic; b was cleared
        assertThat(sup.get("firstResponseSlaMetPct").asDouble()).isEqualTo(100.0);   // a and b answered inside their targets
        assertThat(sup.get("avgFirstResponseMins").asDouble()).isGreaterThanOrEqualTo(0.0);
        Map<String, JsonNode> byAgent = new HashMap<>();
        r.get("agents").forEach(x -> byAgent.put(x.get("user").get("userId").asText(), x));
        assertThat(byAgent.get(agent1.userId().toString()).get("replies").asInt()).isEqualTo(1);
        assertThat(byAgent.get(agent1.userId().toString()).get("notes").asInt()).isEqualTo(1);
        assertThat(byAgent.get(agent1.userId().toString()).get("resolved").asInt()).isEqualTo(1);
        assertThat(byAgent.get(agent2.userId().toString()).get("replies").asInt()).isEqualTo(1);
        assertThat(r.get("workflows").get("runs").asInt()).isZero();
        assertThat(r.get("workflows").path("successRate").isNumber()).as("no runs → no rate, not 0%").isFalse();
        JsonNode com = r.get("commerce");
        assertThat(com.get("publishedProducts").asInt()).isEqualTo(1);
        assertThat(com.get("shopInquiries").asInt()).isEqualTo(3);
        assertThat(com.get("revenueAvailable").asBoolean()).isFalse();
        assertThat(com.path("actualRevenueMinor").isNumber()).isFalse();
        // filters
        assertThat(ok(getAs(an + "?agentId=" + agent2.userId(), admin)).get("support").get("handedOver").asInt()).isEqualTo(1);
        assertThat(ok(getAs(an + "?granularity=week", admin)).get("granularity").asText()).isEqualTo("week");
        assertThat(ok(getAs(an + "?granularity=month&from=" + Instant.now().plus(Duration.ofDays(1)) + "&to=" + Instant.now().plus(Duration.ofDays(2)), admin))
                .get("conversations").get("started").asInt()).isZero();
        assertThat(code(getAs(an + "?granularity=hour", admin))).isEqualTo(400);
        assertThat(code(getAs(an + "?from=" + Instant.now() + "&to=" + Instant.now().minusSeconds(60), admin))).isEqualTo(400);
        String hidden = ok(postJson(in + "/departments", admin, Map.of("name", "Hidden"))).findValues("id").stream()
                .map(JsonNode::asText).filter(x -> !x.isEmpty()).reduce((x, y) -> y).orElseThrow();
        String hiddenId = null;
        for (JsonNode d : ok(getAs(in + "/departments", admin))) if (d.get("name").asText().equals("Hidden")) hiddenId = d.get("id").asText();
        assertThat(hidden).isNotNull();
        assertThat(code(getAs(an + "?departmentId=" + hiddenId, viewer))).isEqualTo(403);
        ok(getAs(an + "?departmentId=" + hiddenId, admin));
        assertThat(code(getAs(an, otherAdmin))).isIn(403, 404);
    }

    @Test
    void sweepAndListenerAreSafeWithNoData() {
        inbox.sweepOnce();
        inbox.onChanged(new InboxService.InboxChanged(UUID.randomUUID(), null, "availability"));
        assertThat(PushCapture.FRAMES.stream().map(DomainEvents.RealtimeFrame::type)).allMatch(t -> t.startsWith("connect."));
    }
}
