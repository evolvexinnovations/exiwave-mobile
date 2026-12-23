package com.exiwave.it;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** 23 Dec (tester rows 1–2): Circles ⋮ → My Invitations — pending, accepted, declined. */
class CircleInvitations1223IT extends AbstractIT {

    private JsonNode inv(Session s) throws Exception { return data(getAs("/api/v1/circles/invitations", s).andExpect(status(200)).andReturn()); }

    @Test
    void addedDirectlyIsAccepted_privacyMakesItPending_declineIsKept() throws Exception {
        Session owner = signUp(), open = signUp(), picky = signUp();
        patchJson("/api/v1/users/me", picky, Map.of("groupAddVisibility", "CONTACTS")).andExpect(status(200));
        String id = data(postJson("/api/v1/circles", owner, Map.of("name", "Invites " + UUID.randomUUID())).andExpect(status(200)).andReturn()).get("id").asText();
        postJson("/api/v1/circles/" + id + "/invites", owner, Map.of("userIds", List.of(open.userId(), picky.userId()))).andExpect(status(200));

        JsonNode a = inv(open);
        assertThat(a).hasSize(1);
        assertThat(a.get(0).get("state").asText()).isEqualTo("ACCEPTED");
        assertThat(a.get(0).get("inviterId").asText()).isEqualTo(owner.userId().toString());

        // not in the owner's contacts list of picky → an invitation, not a direct add
        JsonNode p = inv(picky);
        assertThat(p.get(0).get("state").asText()).isEqualTo("PENDING");
        assertThat(data(getAs("/api/v1/circles?state=INVITED", picky).andReturn()).get("items").toString()).contains(id);
        assertThat(data(getAs("/api/v1/circles/" + id + "/members", owner).andReturn()).toString()).doesNotContain(picky.userId().toString());

        postJson("/api/v1/circles/" + id + "/decline", picky).andExpect(status(200));
        JsonNode d = inv(picky);
        assertThat(d.get(0).get("state").asText()).isEqualTo("DECLINED");
        assertThat(d.get(0).path("decidedAt").asText("")).isNotBlank();

        // declined can be invited again; with the owner now a contact it's a direct add
        postJson("/api/v1/contacts", picky, Map.of("userId", owner.userId())).andExpect(status(200));
        postJson("/api/v1/circles/" + id + "/invites", owner, Map.of("userIds", List.of(picky.userId()))).andExpect(status(200));
        assertThat(inv(picky).get(0).get("state").asText()).isEqualTo("ACCEPTED");
        assertThat(data(getAs("/api/v1/circles", picky).andReturn()).get("items").toString()).contains(id);
    }
}
