package com.exiwave.it;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;

/** 15 Dec (tester TC9): the website's invite page reads the group's name and size without logging in. */
class PublicGroupInviteIT extends AbstractIT {
    @Test
    void anyoneWithTheLinkSeesNameAndSize_nothingElse() throws Exception {
        Session owner = signUp();
        String g = data(postJson("/api/v1/groups", owner, Map.of("name", "Project Team", "description", "secret plans")).andExpect(status(200)).andReturn()).get("id").asText();
        String token = data(getAs("/api/v1/groups/" + g + "/invite-link", owner).andExpect(status(200)).andReturn()).get("token").asText();

        JsonNode p = data(mvc.perform(get("/api/v1/public/groups/join/" + token)).andExpect(status(200)).andReturn());
        assertThat(p.get("name").asText()).isEqualTo("Project Team");
        assertThat(p.get("memberCount").asLong()).isEqualTo(1);
        assertThat(p.has("description")).isFalse();
        assertThat(p.has("id")).isFalse();

        mvc.perform(get("/api/v1/public/groups/join/nope-not-a-real-token")).andExpect(status(404));
        // Resetting the link kills the old one on the website too.
        postJson("/api/v1/groups/" + g + "/invite-link/reset", owner).andExpect(status(200));
        mvc.perform(get("/api/v1/public/groups/join/" + token)).andExpect(status(404));
    }
}
