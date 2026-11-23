package com.exiwave.it;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;

import java.nio.charset.StandardCharsets;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * End-to-end (real PostgreSQL + Redis, real migrations): group settings defaults, admin-only changes,
 * propagation to members, and read-receipt exposure following the group + personal policy.
 */
class GroupSettingsIT extends AbstractIT {
    private static final String CT = Base64.getEncoder().encodeToString("opaque".getBytes(StandardCharsets.UTF_8));

    private List<JsonNode> sync(Session s) throws Exception {
        List<JsonNode> out = new ArrayList<>();
        data(getAs("/api/v1/messages/sync?limit=200", s).andExpect(status(200)).andReturn()).get("envelopes").forEach(out::add);
        return out;
    }

    private List<JsonNode> receipts(Session sender) throws Exception {
        List<JsonNode> out = new ArrayList<>();
        for (JsonNode e : sync(sender)) {
            if (!"receipt".equals(e.get("contentType").asText())) continue;
            out.add(json.readTree(Base64.getDecoder().decode(e.get("ciphertext").asText())));
            postJson("/api/v1/messages/ack", sender, Map.of("acks", List.of(Map.of("envelopeId", e.get("envelopeId").asText(), "state", "PERSISTED")))); // drain
        }
        return out;
    }

    private String sendAndRead(Session from, Session reader, String groupId, String cid) throws Exception {
        String envId = data(postJson("/api/v1/messages/group", from, Map.of("groupId", groupId, "clientMessageId", cid, "contentType", "text", "ciphertext", CT))
                .andExpect(status(200)).andReturn()).get("envelopeId").asText();
        for (JsonNode e : sync(reader)) {
            String id = e.get("envelopeId").asText();
            String st = id.equals(envId) ? "READ" : "DELIVERED";
            if (id.equals(envId)) postJson("/api/v1/messages/ack", reader, Map.of("acks", List.of(Map.of("envelopeId", id, "state", "DELIVERED")))).andExpect(status(200));
            postJson("/api/v1/messages/ack", reader, Map.of("acks", List.of(Map.of("envelopeId", id, "state", st)))).andExpect(status(200));
        }
        return envId;
    }

    @Test
    void settingsDefaults_adminOnly_propagation_andReceiptPolicy() throws Exception {
        Session owner = signUp(), member = signUp(), reader = signUp();
        String groupId = data(postJson("/api/v1/groups", owner, Map.of("name", "Settings", "inviteUserIds", List.of(member.userId(), reader.userId())))
                .andExpect(status(200)).andReturn()).get("id").asText();

        // 1. defaults, read by an ordinary member (read-only)
        JsonNode s = data(getAs("/api/v1/groups/" + groupId + "/settings", member).andExpect(status(200)).andReturn());
        // WhatsApp defaults since 23 Nov 2026: Message info shows who read, and when.
        assertThat(s.get("showReadReceipts").asBoolean()).isTrue();
        assertThat(s.get("trackReadReceipts").asBoolean()).isTrue();
        assertThat(s.get("showReadTimestamps").asBoolean()).isTrue();
        assertThat(s.get("showDeliveryInfo").asBoolean()).isTrue();
        assertThat(s.get("showTypingIndicators").asBoolean()).isTrue();
        assertThat(s.get("whoCanAddMembers").asText()).isEqualTo("ADMINS_ONLY");
        assertThat(s.get("canEdit").asBoolean()).isFalse();
        // non-members can't even read them
        getAs("/api/v1/groups/" + groupId + "/settings", signUp()).andExpect(status(404));

        // 2. ordinary members cannot change settings; nothing changes
        patchJson("/api/v1/groups/" + groupId + "/settings", member, Map.of("trackReadReceipts", false)).andExpect(status(403));
        assertThat(data(getAs("/api/v1/groups/" + groupId + "/settings", owner).andReturn()).get("showReadReceipts").asBoolean()).isTrue();
        // and with "admins only" adding, a member can't add people
        postJson("/api/v1/groups/" + groupId + "/invites", member, Map.of("userIds", List.of(signUp().userId()))).andExpect(status(403));

        // 3. default group: the reader moves to "Read by" (READ with who and when)
        sync(owner); // drain group-join events
        sendAndRead(owner, reader, groupId, "m0");
        JsonNode read0 = receipts(owner).stream().filter(x -> "READ".equals(x.get("state").asText())).findFirst().orElseThrow();
        assertThat(read0.get("recipientId").asText()).isEqualTo(reader.userId().toString());
        assertThat(read0.has("at")).isTrue();

        // 3b. the owner turns read receipts off: the sender never learns who READ (only delivery info)
        patchJson("/api/v1/groups/" + groupId + "/settings", owner, Map.of("trackReadReceipts", false, "showReadTimestamps", false)).andExpect(status(200));
        sync(owner);
        sendAndRead(owner, reader, groupId, "m1");
        List<JsonNode> r1 = receipts(owner);
        assertThat(r1).isNotEmpty();
        assertThat(r1).noneMatch(x -> "READ".equals(x.get("state").asText()));

        // 4. owner turns on "who has seen" (tracking switches on with it), timestamps still hidden
        JsonNode on = data(patchJson("/api/v1/groups/" + groupId + "/settings", owner, Map.of("showReadReceipts", true)).andExpect(status(200)).andReturn());
        assertThat(on.get("trackReadReceipts").asBoolean()).isTrue();
        // propagation: members receive a group-event about the change
        assertThat(sync(member)).anyMatch(e -> "group-event".equals(e.get("contentType").asText())
                && new String(Base64.getDecoder().decode(e.get("ciphertext").asText()), StandardCharsets.UTF_8).contains("group.settings-updated"));
        sendAndRead(owner, reader, groupId, "m2");
        JsonNode read = receipts(owner).stream().filter(x -> "READ".equals(x.get("state").asText())).findFirst().orElseThrow();
        assertThat(read.get("recipientId").asText()).isEqualTo(reader.userId().toString());
        assertThat(read.has("at")).as("read timestamps are a separate opt-in").isFalse();

        // 5. timestamps on → READ carries its time
        patchJson("/api/v1/groups/" + groupId + "/settings", owner, Map.of("showReadTimestamps", true)).andExpect(status(200));
        sendAndRead(owner, reader, groupId, "m3");
        assertThat(receipts(owner).stream().filter(x -> "READ".equals(x.get("state").asText())).findFirst().orElseThrow().has("at")).isTrue();

        // 6. the reader's personal opt-out beats the group setting
        patchJson("/api/v1/privacy/policy", reader, Map.of("readReceiptsEnabled", false)).andExpect(status(200));
        sendAndRead(owner, reader, groupId, "m4");
        assertThat(receipts(owner)).noneMatch(x -> "READ".equals(x.get("state").asText()));

        // 7. tracking off again → also hidden, immediately
        patchJson("/api/v1/privacy/policy", reader, Map.of("readReceiptsEnabled", true)).andExpect(status(200));
        JsonNode off = data(patchJson("/api/v1/groups/" + groupId + "/settings", owner, Map.of("trackReadReceipts", false)).andExpect(status(200)).andReturn());
        assertThat(off.get("showReadReceipts").asBoolean()).isFalse();
        sendAndRead(owner, reader, groupId, "m5");
        assertThat(receipts(owner)).noneMatch(x -> "READ".equals(x.get("state").asText()));

        // 8. who can send: admins only → members are refused by the server
        patchJson("/api/v1/groups/" + groupId + "/settings", owner, Map.of("whoCanSendMessages", "ADMINS_ONLY")).andExpect(status(200));
        postJson("/api/v1/messages/group", member, Map.of("groupId", groupId, "clientMessageId", "m6", "contentType", "text", "ciphertext", CT)).andExpect(status(403));
    }

    @Test
    void removeMemberAndRoleChange_workDespiteLongAuditTargets() throws Exception {
        // Regression: audit target "groupId:userId" (73 chars) used to overflow its 64-char column and fail the request.
        Session owner = signUp(), m1 = signUp(), m2 = signUp();
        String groupId = data(postJson("/api/v1/groups", owner, Map.of("name", "R", "inviteUserIds", List.of(m1.userId(), m2.userId())))
                .andExpect(status(200)).andReturn()).get("id").asText();
        putJson("/api/v1/groups/" + groupId + "/members/" + m1.userId() + "/role", owner, Map.of("role", "ADMIN")).andExpect(status(200));
        deleteAs("/api/v1/groups/" + groupId + "/members/" + m2.userId(), owner).andExpect(status(200));
        JsonNode members = data(getAs("/api/v1/groups/" + groupId + "/members", owner).andExpect(status(200)).andReturn());
        assertThat(members.toString()).doesNotContain(m2.userId().toString()).contains(m1.userId().toString());
    }

    @Test
    void presence_followsPersonalPrivacy_notGroupMembership() throws Exception {
        Session a = signUp(), b = signUp();
        data(postJson("/api/v1/groups", a, Map.of("name", "P", "inviteUserIds", List.of(b.userId()))).andExpect(status(200)).andReturn());
        // same group, not a contact, defaults (contacts only): nothing visible
        JsonNode p = data(getAs("/api/v1/presence/" + a.userId(), b).andExpect(status(200)).andReturn());
        assertThat(p.path("online").isMissingNode() || p.path("online").isNull()).isTrue();
        assertThat(p.path("lastSeenAt").isMissingNode() || p.path("lastSeenAt").isNull()).isTrue();
        // a opens last seen to everyone → visible
        patchJson("/api/v1/privacy/presence", a, Map.of("lastSeen", "EVERYONE")).andExpect(status(200));
        JsonNode p2 = data(getAs("/api/v1/presence/" + a.userId(), b).andReturn());
        assertThat(p2.path("online").isBoolean()).as("visible once opened to everyone").isTrue();
        // a sets nobody → hidden again
        patchJson("/api/v1/privacy/presence", a, Map.of("lastSeen", "NOBODY")).andExpect(status(200));
        JsonNode p3 = data(getAs("/api/v1/presence/" + a.userId(), b).andReturn());
        assertThat(p3.path("online").isMissingNode() || p3.path("online").isNull()).isTrue();
        assertThat(p3.path("lastSeenAt").isMissingNode() || p3.path("lastSeenAt").isNull()).isTrue();
        // own settings round-trip
        JsonNode mine = data(getAs("/api/v1/privacy/presence", a).andReturn());
        assertThat(mine.get("lastSeen").asText()).isEqualTo("NOBODY");
        assertThat(mine.get("typingIndicators").asBoolean()).isTrue();
    }
}
