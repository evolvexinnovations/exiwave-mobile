package com.exiwave.it;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * 30 Dec (web tester row 13): with "Who can add me to groups" = Nobody, accepting the invitation (or joining another
 * way, here the group's invite link) leaves NO pending invitation behind, so Join / Decline disappear.
 */
class GroupInviteJoined1230IT extends AbstractIT {

    private String invite(Session owner, Session picky, String name) throws Exception {
        String g = data(postJson("/api/v1/groups", owner, Map.of("name", name)).andExpect(status(200)).andReturn()).get("id").asText();
        assertThat(data(postJson("/api/v1/groups/" + g + "/invites", owner, Map.of("userIds", List.of(picky.userId()))).andExpect(status(200)).andReturn())
                .get("invited").asInt()).isEqualTo(1);
        return g;
    }

    private JsonNode pending(Session s) throws Exception {
        return data(getAs("/api/v1/groups/invites?size=50", s).andExpect(status(200)).andReturn()).get("items");
    }

    @Test
    void acceptingClearsTheInvitation() throws Exception {
        Session owner = signUp(), picky = signUp();
        patchJson("/api/v1/users/me", picky, Map.of("groupAddVisibility", "NOBODY")).andExpect(status(200));
        invite(owner, picky, "Row 13 accept");
        JsonNode inv = pending(picky);
        assertThat(inv).hasSize(1);
        postJson("/api/v1/groups/invites/" + inv.get(0).get("id").asText() + "/accept", picky).andExpect(status(200));
        assertThat(pending(picky)).isEmpty();
    }

    @Test
    void joiningByLinkSettlesThePendingInvitation() throws Exception {
        Session owner = signUp(), picky = signUp();
        patchJson("/api/v1/users/me", picky, Map.of("groupAddVisibility", "NOBODY")).andExpect(status(200));
        String g = invite(owner, picky, "Row 13 link");
        assertThat(pending(picky)).hasSize(1);
        String token = data(getAs("/api/v1/groups/" + g + "/invite-link", owner).andExpect(status(200)).andReturn()).get("token").asText();
        postJson("/api/v1/groups/join/" + token, picky).andExpect(status(200));
        assertThat(pending(picky)).isEmpty();
        // and it is listed under past invitations as joined
        JsonNode past = data(getAs("/api/v1/groups/invites?size=50&past=true", picky).andExpect(status(200)).andReturn()).get("items");
        assertThat(past).anySatisfy(i -> assertThat(i.get("state").asText()).isEqualTo("ACCEPTED"));
    }
}
