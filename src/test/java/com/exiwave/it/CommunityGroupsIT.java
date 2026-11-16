package com.exiwave.it;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/** Groups inside a community: admins add / create / remove them; members see and join them. */
class CommunityGroupsIT extends AbstractIT {

    private String circle(Session owner, String name) throws Exception {
        return data(postJson("/api/v1/circles", owner, Map.of("name", name, "kind", "OTHER")).andExpect(status(200)).andReturn()).get("id").asText();
    }

    @Test
    void addCreateJoinAndRemoveGroups() throws Exception {
        Session owner = signUp();
        Session member = signUp();
        postJson("/api/v1/contacts", owner, Map.of("userId", member.userId())).andReturn();
        postJson("/api/v1/contacts", member, Map.of("userId", owner.userId())).andReturn();
        String c = circle(owner, "Green Park");
        postJson("/api/v1/circles/" + c + "/invites", owner, Map.of("userIds", List.of(member.userId()))).andExpect(status(200));
        postJson("/api/v1/circles/" + c + "/accept", member).andReturn(); // auto-added (contacts) or accepted

        // Owner adds a group they own, and creates a new one inside the community.
        String g1 = data(postJson("/api/v1/groups", owner, Map.of("name", "Parents")).andExpect(status(200)).andReturn()).get("id").asText();
        assertThat(data(postJson("/api/v1/circles/" + c + "/groups", owner, Map.of("groupId", g1)).andExpect(status(200)).andReturn()).get("name").asText()).isEqualTo("Parents");
        String g2 = data(postJson("/api/v1/circles/" + c + "/groups/new", owner, Map.of("name", "Walkers")).andExpect(status(200)).andReturn()).get("groupId").asText();

        // The member sees both, not yet a member; joins one.
        JsonNode list = data(getAs("/api/v1/circles/" + c + "/groups", member).andExpect(status(200)).andReturn());
        assertThat(list).hasSize(2);
        assertThat(list).allMatch(g -> !g.get("member").asBoolean());
        assertThat(data(postJson("/api/v1/circles/" + c + "/groups/" + g2 + "/join", member).andExpect(status(200)).andReturn()).get("member").asBoolean()).isTrue();
        assertThat(data(getAs("/api/v1/groups/" + g2 + "/members", member).andExpect(status(200)).andReturn())).anyMatch(m -> m.get("userId").asText().equals(member.userId().toString()));

        // A plain member can't add or remove groups; a group can't be in two communities.
        String mine = data(postJson("/api/v1/groups", member, Map.of("name", "Mine")).andExpect(status(200)).andReturn()).get("id").asText();
        postJson("/api/v1/circles/" + c + "/groups", member, Map.of("groupId", mine)).andExpect(status(403));
        String other = circle(owner, "Other");
        postJson("/api/v1/circles/" + other + "/groups", owner, Map.of("groupId", g1)).andExpect(status(409));

        // Removing a group from the community keeps the group.
        deleteAs("/api/v1/circles/" + c + "/groups/" + g1, owner).andExpect(status(200));
        assertThat(data(getAs("/api/v1/circles/" + c + "/groups", member).andReturn())).hasSize(1);
        getAs("/api/v1/groups/" + g1, owner).andExpect(status(200));

        // Outsiders see nothing.
        Session stranger = signUp();
        getAs("/api/v1/circles/" + c + "/groups", stranger).andExpect(status(404));

        // Deleting a community frees its groups: Walkers can join another community.
        deleteAs("/api/v1/circles/" + c, owner).andExpect(status(200));
        postJson("/api/v1/circles/" + other + "/groups", owner, Map.of("groupId", g2)).andExpect(status(200));
    }
}
