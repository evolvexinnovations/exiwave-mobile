package com.exiwave.it;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Owner's rule (Nov 2026): only the people who run a community see who its members are. An ordinary member sees the
 * owner, the moderators and themselves — in the community and in its announcement group — and nobody else.
 */
class CommunityMemberPrivacyIT extends AbstractIT {

    private List<String> ids(JsonNode list) {
        List<String> out = new ArrayList<>();
        list.forEach(m -> out.add(m.get("userId").asText()));
        return out;
    }

    @Test
    void onlyOwnerAndModeratorsSeeEveryMember_membersSeeAdminsAndThemselves() throws Exception {
        Session owner = signUp(), mod = signUp(), asha = signUp(), ravi = signUp(), outsider = signUp();
        JsonNode c = data(postJson("/api/v1/circles", owner, Map.of("name", "Lakeview Residents", "kind", "INTEREST")).andExpect(status(200)).andReturn());
        String circleId = c.get("id").asText(), groupId = c.get("announcementGroupId").asText();
        postJson("/api/v1/circles/" + circleId + "/invites", owner, Map.of("userIds", List.of(mod.userId(), asha.userId(), ravi.userId()))).andExpect(status(200));
        mvc.perform(auth(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put("/api/v1/circles/" + circleId + "/members/" + mod.userId() + "/role?role=MODERATOR"), owner))
                .andExpect(status(200));

        String o = owner.userId().toString(), m = mod.userId().toString(), a = asha.userId().toString(), r = ravi.userId().toString();

        // community list
        assertThat(ids(data(getAs("/api/v1/circles/" + circleId + "/members", owner).andExpect(status(200)).andReturn()))).containsExactlyInAnyOrder(o, m, a, r);
        assertThat(ids(data(getAs("/api/v1/circles/" + circleId + "/members", mod).andExpect(status(200)).andReturn()))).containsExactlyInAnyOrder(o, m, a, r);
        assertThat(ids(data(getAs("/api/v1/circles/" + circleId + "/members", asha).andExpect(status(200)).andReturn()))).containsExactlyInAnyOrder(o, m, a);
        assertThat(ids(data(getAs("/api/v1/circles/" + circleId + "/members", ravi).andExpect(status(200)).andReturn()))).containsExactlyInAnyOrder(o, m, r);
        getAs("/api/v1/circles/" + circleId + "/members", outsider).andExpect(status(404));

        // the announcement group mirrors the community, so it follows the same rule
        assertThat(ids(data(getAs("/api/v1/groups/" + groupId + "/members", owner).andExpect(status(200)).andReturn()))).containsExactlyInAnyOrder(o, m, a, r);
        assertThat(ids(data(getAs("/api/v1/groups/" + groupId + "/members", mod).andExpect(status(200)).andReturn()))).containsExactlyInAnyOrder(o, m, a, r);
        assertThat(ids(data(getAs("/api/v1/groups/" + groupId + "/members", asha).andExpect(status(200)).andReturn()))).containsExactlyInAnyOrder(o, m, a);
        getAs("/api/v1/groups/" + groupId + "/members", outsider).andExpect(status(404));

        // the count stays visible (like WhatsApp), the names don't
        assertThat(data(getAs("/api/v1/circles/" + circleId, asha).andExpect(status(200)).andReturn()).get("memberCount").asLong()).isEqualTo(4);

        // an ordinary group keeps the normal rule: every member sees every member
        JsonNode g = data(postJson("/api/v1/groups", owner, Map.of("name", "Book club", "inviteUserIds", List.of(asha.userId(), ravi.userId()))).andExpect(status(200)).andReturn());
        assertThat(ids(data(getAs("/api/v1/groups/" + g.get("id").asText() + "/members", asha).andExpect(status(200)).andReturn()))).containsExactlyInAnyOrder(o, a, r);
    }
}
