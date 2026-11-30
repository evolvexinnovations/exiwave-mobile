package com.exiwave.it;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Base64;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * QA TC-97 (30 Nov): "Group Info → Exit Group" against real Postgres. Normal member, admin, owner (ownership
 * handed on), last member, repeated leave, no sending afterwards, the group stays for everyone else.
 */
class LeaveGroupIT extends AbstractIT {

    private static final String CT = Base64.getEncoder().encodeToString("opaque".getBytes(StandardCharsets.UTF_8));

    private String newGroup(Session owner, Session... members) throws Exception {
        return data(postJson("/api/v1/groups", owner, Map.of("name", "Trek club", "inviteUserIds", Arrays.stream(members).map(Session::userId).toList()))
                .andExpect(status(200)).andReturn()).get("id").asText();
    }

    private JsonNode group(Session as, String g) throws Exception {
        return data(getAs("/api/v1/groups/" + g, as).andExpect(status(200)).andReturn());
    }

    private List<String> memberIds(Session as, String g) throws Exception {
        List<String> out = new ArrayList<>();
        data(getAs("/api/v1/groups/" + g + "/members", as).andExpect(status(200)).andReturn()).forEach(m -> out.add(m.get("userId").asText()));
        return out;
    }

    private String roleOf(Session as, String g, Session who) throws Exception {
        for (JsonNode m : data(getAs("/api/v1/groups/" + g + "/members", as).andExpect(status(200)).andReturn())) {
            if (m.get("userId").asText().equals(who.userId().toString())) return m.get("role").asText();
        }
        return null;
    }

    private List<String> myGroupIds(Session as) throws Exception {
        List<String> out = new ArrayList<>();
        data(getAs("/api/v1/groups", as).andExpect(status(200)).andReturn()).get("items").forEach(g -> out.add(g.get("id").asText()));
        return out;
    }

    private List<String> groupEvents(Session s) throws Exception {
        List<String> out = new ArrayList<>();
        for (JsonNode e : data(getAs("/api/v1/messages/sync?limit=200", s).andExpect(status(200)).andReturn()).get("envelopes")) {
            if (!"group-event".equals(e.get("contentType").asText())) continue;
            out.add(json.readTree(Base64.getDecoder().decode(e.get("ciphertext").asText())).get("event").asText());
            postJson("/api/v1/messages/ack", s, Map.of("acks", List.of(Map.of("envelopeId", e.get("envelopeId").asText(), "state", "PERSISTED"))));
        }
        return out;
    }

    @Test
    void memberLeaves_groupStaysForOthers_countDrops_cannotSendOrReadAfterwards() throws Exception {
        Session owner = signUp(), a = signUp(), b = signUp();
        String g = newGroup(owner, a, b);
        assertThat(group(owner, g).get("memberCount").asLong()).isEqualTo(3);

        postJson("/api/v1/groups/" + g + "/leave", b).andExpect(status(200));

        assertThat(memberIds(owner, g)).doesNotContain(b.userId().toString()).hasSize(2);
        assertThat(group(owner, g).get("memberCount").asLong()).isEqualTo(2);
        assertThat(group(a, g).get("name").asText()).isEqualTo("Trek club");                 // still there for the others
        assertThat(myGroupIds(b)).doesNotContain(g);                                          // gone from the leaver's list
        postJson("/api/v1/messages/group", b, Map.of("groupId", g, "clientMessageId", "after-leave", "contentType", "text", "ciphertext", CT))
                .andExpect(status(403));                                                      // can't send any more
        getAs("/api/v1/groups/" + g + "/members", b).andExpect(status(404));                  // nor see the members
        postJson("/api/v1/messages/group", a, Map.of("groupId", g, "clientMessageId", "still-works", "contentType", "text", "ciphertext", CT))
                .andExpect(status(200));                                                      // the rest carry on
    }

    @Test
    void leavingTwice_isRefusedQuietlyWithNotFound_neverAServerError() throws Exception {
        Session owner = signUp(), a = signUp();
        String g = newGroup(owner, a);
        postJson("/api/v1/groups/" + g + "/leave", a).andExpect(status(200));
        postJson("/api/v1/groups/" + g + "/leave", a).andExpect(status(404));    // the app treats this as "already left"
        assertThat(memberIds(owner, g)).containsExactly(owner.userId().toString());
    }

    @Test
    void adminLeaves_ownerUnchanged() throws Exception {
        Session owner = signUp(), admin = signUp(), m = signUp();
        String g = newGroup(owner, admin, m);
        putJson("/api/v1/groups/" + g + "/members/" + admin.userId() + "/role", owner, Map.of("role", "ADMIN")).andExpect(status(200));
        postJson("/api/v1/groups/" + g + "/leave", admin).andExpect(status(200));
        assertThat(roleOf(owner, g, owner)).isEqualTo("OWNER");
        assertThat(memberIds(owner, g)).containsExactlyInAnyOrder(owner.userId().toString(), m.userId().toString());
    }

    @Test
    void ownerLeaves_ownershipGoesToTheAdmin_andTheNewOwnerIsTold() throws Exception {
        Session owner = signUp(), m = signUp(), admin = signUp();
        String g = newGroup(owner, m, admin);
        putJson("/api/v1/groups/" + g + "/members/" + admin.userId() + "/role", owner, Map.of("role", "ADMIN")).andExpect(status(200));
        groupEvents(admin); groupEvents(m);
        postJson("/api/v1/groups/" + g + "/leave", owner).andExpect(status(200));
        assertThat(roleOf(admin, g, admin)).isEqualTo("OWNER");
        assertThat(group(admin, g).get("myRole").asText()).isEqualTo("OWNER");
        assertThat(groupEvents(admin)).contains("group.member-left");
        assertThat(groupEvents(m)).doesNotContain("group.member-left");                    // still quiet for plain members
    }

    @Test
    void ownerLeaves_noAdmins_longestMemberBecomesOwner_andIsTold() throws Exception {
        Session owner = signUp(), first = signUp();
        String g = newGroup(owner, first);
        Session later = signUp();
        postJson("/api/v1/groups/" + g + "/invites", owner, Map.of("userIds", List.of(later.userId()))).andExpect(status(200));
        assertThat(memberIds(owner, g)).contains(later.userId().toString());
        groupEvents(first);
        postJson("/api/v1/groups/" + g + "/leave", owner).andExpect(status(200));
        assertThat(roleOf(first, g, first)).isEqualTo("OWNER");
        assertThat(groupEvents(first)).contains("group.member-left");                       // new owner learns it (30 Nov fix)
    }

    @Test
    void lastMemberLeaves_groupIsClosed() throws Exception {
        Session owner = signUp();
        String g = data(postJson("/api/v1/groups", owner, Map.of("name", "Just me")).andExpect(status(200)).andReturn()).get("id").asText();
        postJson("/api/v1/groups/" + g + "/leave", owner).andExpect(status(200));
        getAs("/api/v1/groups/" + g, owner).andExpect(status(404));
        assertThat(myGroupIds(owner)).doesNotContain(g);
    }
}
