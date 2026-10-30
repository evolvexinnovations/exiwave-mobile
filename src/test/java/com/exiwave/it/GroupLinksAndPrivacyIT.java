package com.exiwave.it;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;

import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * WhatsApp parity, end to end (real PostgreSQL + Redis + migrations): group invite links, reset,
 * "approve new members" join requests, "who can add me to groups", "About" privacy and leaving quietly.
 */
class GroupLinksAndPrivacyIT extends AbstractIT {

    private String newGroup(Session owner, Session... members) throws Exception {
        return data(postJson("/api/v1/groups", owner, Map.of("name", "Trek club", "inviteUserIds", Arrays.stream(members).map(Session::userId).toList()))
                .andExpect(status(200)).andReturn()).get("id").asText();
    }

    private List<String> memberIds(Session as, String groupId) throws Exception {
        List<String> out = new ArrayList<>();
        data(getAs("/api/v1/groups/" + groupId + "/members", as).andExpect(status(200)).andReturn()).forEach(m -> out.add(m.get("userId").asText()));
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
    void inviteLink_join_reset_andMemberRules() throws Exception {
        Session owner = signUp(), member = signUp(), outsider = signUp(), late = signUp();
        String g = newGroup(owner, member);

        // default "admins add members": an ordinary member can't share the link
        getAs("/api/v1/groups/" + g + "/invite-link", member).andExpect(status(403));
        JsonNode link = data(getAs("/api/v1/groups/" + g + "/invite-link", owner).andExpect(status(200)).andReturn());
        String token = link.get("token").asText();
        assertThat(token).hasSizeGreaterThanOrEqualTo(20);
        assertThat(link.get("url").asText()).endsWith("/g/" + token);
        // asking again returns the same link
        assertThat(data(getAs("/api/v1/groups/" + g + "/invite-link", owner).andReturn()).get("token").asText()).isEqualTo(token);

        // preview shows the group but not who is in it
        JsonNode pv = data(getAs("/api/v1/groups/join/" + token, outsider).andExpect(status(200)).andReturn());
        assertThat(pv.get("name").asText()).isEqualTo("Trek club");
        assertThat(pv.get("memberCount").asLong()).isEqualTo(2);
        assertThat(pv.get("alreadyMember").asBoolean()).isFalse();
        assertThat(pv.has("members")).isFalse();

        JsonNode joined = data(postJson("/api/v1/groups/join/" + token, outsider).andExpect(status(200)).andReturn());
        assertThat(joined.get("status").asText()).isEqualTo("JOINED");
        assertThat(memberIds(owner, g)).contains(outsider.userId().toString());
        // joining twice is harmless
        assertThat(data(postJson("/api/v1/groups/join/" + token, outsider).andReturn()).get("status").asText()).isEqualTo("JOINED");

        // only admins reset; the old link dies immediately
        postJson("/api/v1/groups/" + g + "/invite-link/reset", member).andExpect(status(403));
        String token2 = data(postJson("/api/v1/groups/" + g + "/invite-link/reset", owner).andExpect(status(200)).andReturn()).get("token").asText();
        assertThat(token2).isNotEqualTo(token);
        getAs("/api/v1/groups/join/" + token, late).andExpect(status(404));
        postJson("/api/v1/groups/join/" + token, late).andExpect(status(404));
        postJson("/api/v1/groups/join/" + token2, late).andExpect(status(200));
        // junk tokens are just "not found"
        getAs("/api/v1/groups/join/short", late).andExpect(status(404));
    }

    @Test
    void approveNewMembers_requests_approve_reject() throws Exception {
        Session owner = signUp(), member = signUp(), alice = signUp(), bob = signUp(), carol = signUp();
        String g = newGroup(owner, member);
        String token = data(getAs("/api/v1/groups/" + g + "/invite-link", owner).andReturn()).get("token").asText();

        // only admins switch approval on
        patchJson("/api/v1/groups/" + g + "/settings", member, Map.of("joinApproval", true)).andExpect(status(403));
        JsonNode s = data(patchJson("/api/v1/groups/" + g + "/settings", owner, Map.of("joinApproval", true)).andExpect(status(200)).andReturn());
        assertThat(s.get("joinApproval").asBoolean()).isTrue();

        assertThat(data(postJson("/api/v1/groups/join/" + token, alice).andExpect(status(200)).andReturn()).get("status").asText()).isEqualTo("REQUESTED");
        assertThat(data(postJson("/api/v1/groups/join/" + token, bob).andReturn()).get("status").asText()).isEqualTo("REQUESTED");
        postJson("/api/v1/groups/join/" + token, bob).andExpect(status(200)); // asking again doesn't duplicate
        assertThat(data(getAs("/api/v1/groups/join/" + token, alice).andReturn()).get("requestPending").asBoolean()).isTrue();
        assertThat(memberIds(owner, g)).doesNotContain(alice.userId().toString());
        // a requester can't see the group yet
        getAs("/api/v1/groups/" + g, alice).andExpect(status(404));

        // admins see the queue (and the count in settings); members don't
        getAs("/api/v1/groups/" + g + "/join-requests", member).andExpect(status(403));
        JsonNode q = data(getAs("/api/v1/groups/" + g + "/join-requests", owner).andExpect(status(200)).andReturn());
        assertThat(q).hasSize(2);
        assertThat(data(getAs("/api/v1/groups/" + g + "/settings", owner).andReturn()).get("pendingJoinRequests").asLong()).isEqualTo(2);

        postJson("/api/v1/groups/" + g + "/join-requests/" + alice.userId() + "/approve", member).andExpect(status(403));
        postJson("/api/v1/groups/" + g + "/join-requests/" + alice.userId() + "/approve", owner).andExpect(status(200));
        postJson("/api/v1/groups/" + g + "/join-requests/" + bob.userId() + "/reject", owner).andExpect(status(200));
        List<String> now = memberIds(owner, g);
        assertThat(now).contains(alice.userId().toString()).doesNotContain(bob.userId().toString());
        postJson("/api/v1/groups/" + g + "/join-requests/" + bob.userId() + "/approve", owner).andExpect(status(404)); // already decided

        // a request can be withdrawn; turning approval off lets the waiting people in
        postJson("/api/v1/groups/join/" + token, carol).andExpect(status(200));
        deleteAs("/api/v1/groups/join/" + token + "/request", carol).andExpect(status(200));
        assertThat(data(getAs("/api/v1/groups/" + g + "/join-requests", owner).andReturn())).isEmpty();
        postJson("/api/v1/groups/join/" + token, carol).andExpect(status(200));
        patchJson("/api/v1/groups/" + g + "/settings", owner, Map.of("joinApproval", false)).andExpect(status(200));
        assertThat(memberIds(owner, g)).contains(carol.userId().toString());
    }

    @Test
    void whoCanAddMeToGroups_sendsAPrivateInviteInstead() throws Exception {
        Session owner = signUp(), picky = signUp(), friend = signUp(), easy = signUp();
        // picky: nobody may add me directly; friend: only my contacts
        assertThat(data(patchJson("/api/v1/users/me", picky, Map.of("groupAddVisibility", "NOBODY")).andExpect(status(200)).andReturn())
                .get("groupAddVisibility").asText()).isEqualTo("NOBODY");
        patchJson("/api/v1/users/me", friend, Map.of("groupAddVisibility", "CONTACTS")).andExpect(status(200));

        String g = data(postJson("/api/v1/groups", owner, Map.of("name", "Party")).andExpect(status(200)).andReturn()).get("id").asText();
        JsonNode r = data(postJson("/api/v1/groups/" + g + "/invites", owner, Map.of("userIds", List.of(picky.userId(), friend.userId(), easy.userId())))
                .andExpect(status(200)).andReturn());
        assertThat(r.get("sent").asInt()).isEqualTo(1);     // easy
        assertThat(r.get("invited").asInt()).isEqualTo(2);  // picky + friend get an invite
        assertThat(memberIds(owner, g)).contains(easy.userId().toString()).doesNotContain(picky.userId().toString(), friend.userId().toString());

        // the invite shows up for them and accepting joins
        JsonNode inv = data(getAs("/api/v1/groups/invites", picky).andExpect(status(200)).andReturn()).get("items");
        assertThat(inv).hasSize(1);
        assertThat(inv.get(0).get("groupName").asText()).isEqualTo("Party");
        postJson("/api/v1/groups/invites/" + inv.get(0).get("id").asText() + "/accept", picky).andExpect(status(200));
        assertThat(memberIds(owner, g)).contains(picky.userId().toString());

        // once friend saves owner as a contact, owner can add them straight in
        String g2 = data(postJson("/api/v1/groups", owner, Map.of("name", "Party 2")).andReturn()).get("id").asText();
        postJson("/api/v1/contacts", friend, Map.of("userId", owner.userId())).andExpect(status(200));
        JsonNode r2 = data(postJson("/api/v1/groups/" + g2 + "/invites", owner, Map.of("userIds", List.of(friend.userId()))).andReturn());
        assertThat(r2.get("sent").asInt()).isEqualTo(1);
    }

    @Test
    void aboutPrivacy() throws Exception {
        Session me = signUp(), saved = signUp(), stranger = signUp();
        patchJson("/api/v1/users/me", me, Map.of("about", "Hiking every Sunday", "aboutVisibility", "CONTACTS")).andExpect(status(200));
        postJson("/api/v1/contacts", me, Map.of("userId", saved.userId())).andExpect(status(200));

        assertThat(data(getAs("/api/v1/contacts/profile/" + me.userId(), saved).andReturn()).get("about").asText()).isEqualTo("Hiking every Sunday");
        assertThat(data(getAs("/api/v1/contacts/profile/" + me.userId(), stranger).andReturn()).hasNonNull("about")).isFalse();
        // in the stranger's own contact list too
        postJson("/api/v1/contacts", stranger, Map.of("userId", me.userId())).andExpect(status(200));
        JsonNode list = data(getAs("/api/v1/contacts", stranger).andReturn()).get("items");
        assertThat(list.get(0).path("about").asText("")).isEmpty();
        // I always see my own
        assertThat(data(getAs("/api/v1/users/me", me).andReturn()).get("about").asText()).isEqualTo("Hiking every Sunday");

        patchJson("/api/v1/users/me", me, Map.of("aboutVisibility", "NOBODY")).andExpect(status(200));
        assertThat(data(getAs("/api/v1/contacts/profile/" + me.userId(), saved).andReturn()).hasNonNull("about")).isFalse();
    }

    @Test
    void leavingIsQuiet_onlyAdminsAreTold() throws Exception {
        Session owner = signUp(), a = signUp(), b = signUp();
        String g = newGroup(owner, a, b);
        groupEvents(owner); groupEvents(a); groupEvents(b); // drain joins
        postJson("/api/v1/groups/" + g + "/leave", b).andExpect(status(200));
        assertThat(groupEvents(owner)).contains("group.member-left");
        assertThat(groupEvents(a)).doesNotContain("group.member-left");
        assertThat(memberIds(owner, g)).doesNotContain(b.userId().toString());
    }
}
