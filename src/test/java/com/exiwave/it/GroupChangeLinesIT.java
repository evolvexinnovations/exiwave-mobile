package com.exiwave.it;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

/**
 * 5 Dec (owner): changing a group's name / description / "only admins can send" / photo shows for every member:
 * each member gets a group-event saying WHAT changed (the app turns it into a chat line and refreshes the group).
 */
class GroupChangeLinesIT extends AbstractIT {
    @Autowired JdbcTemplate jdbc;
    private static final byte[] JPEG = { (byte) 0xFF, (byte) 0xD8, (byte) 0xFF, (byte) 0xE0, 0, 16, 'J', 'F', 'I', 'F', 0, 1 };

    private List<JsonNode> events(Session s) throws Exception {
        List<JsonNode> out = new ArrayList<>();
        for (JsonNode e : data(getAs("/api/v1/messages/sync?limit=200", s).andExpect(status(200)).andReturn()).get("envelopes")) {
            if (!"group-event".equals(e.get("contentType").asText())) continue;
            out.add(json.readTree(new String(Base64.getDecoder().decode(e.get("ciphertext").asText()), StandardCharsets.UTF_8)));
            postJson("/api/v1/messages/ack", s, Map.of("acks", List.of(Map.of("envelopeId", e.get("envelopeId").asText(), "state", "PERSISTED"))));
        }
        return out;
    }

    private List<JsonNode> updates(Session s) throws Exception {
        return events(s).stream().filter(p -> "group.updated".equals(p.get("event").asText())).toList();
    }

    @Test
    void membersAreToldWhatChanged() throws Exception {
        Session owner = signUp(), member = signUp();
        String g = data(postJson("/api/v1/groups", owner, Map.of("name", "Frnds", "inviteUserIds", List.of(member.userId()))).andExpect(status(200)).andReturn()).get("id").asText();
        jdbc.update("insert into group_member (id, group_id, user_id, role, joined_at) values (?, ?::uuid, ?, 'MEMBER', now()) on conflict (group_id, user_id) do nothing",
                UUID.randomUUID(), g, member.userId());
        events(member);

        // Name + description in one edit → two lines; the name is in the event.
        patchJson("/api/v1/groups/" + g, owner, Map.of("name", "  Best Frnds ", "description", "Weekend plans")).andExpect(status(200));
        List<JsonNode> u = updates(member);
        assertThat(u).hasSize(2);
        assertThat(u).anyMatch(p -> p.path("detail").path("name").asText().equals("Best Frnds") && p.get("actorId").asText().equals(owner.userId().toString()));
        assertThat(u).anyMatch(p -> p.path("detail").path("description").asText().equals("1"));
        assertThat(data(getAs("/api/v1/groups/" + g, member).andReturn()).get("name").asText()).isEqualTo("Best Frnds");

        // The same name again: nothing to report (but still a refresh signal, without detail).
        patchJson("/api/v1/groups/" + g, owner, Map.of("name", "Best Frnds")).andExpect(status(200));
        u = updates(member);
        assertThat(u).hasSize(1);
        assertThat(u.get(0).has("detail")).isFalse();

        // Only admins can send.
        patchJson("/api/v1/groups/" + g, owner, Map.of("onlyAdminsPost", true)).andExpect(status(200));
        assertThat(updates(member)).singleElement().satisfies(p -> assertThat(p.path("detail").path("onlyAdminsPost").asText()).isEqualTo("true"));

        // Photo set / removed.
        mvc.perform(auth(put("/api/v1/groups/" + g + "/avatar").contentType(MediaType.IMAGE_JPEG).content(JPEG), owner)).andExpect(status(200));
        assertThat(updates(member)).singleElement().satisfies(p -> assertThat(p.path("detail").path("photo").asText()).isEqualTo("set"));
        deleteAs("/api/v1/groups/" + g + "/avatar", owner).andExpect(status(200));
        assertThat(updates(member)).singleElement().satisfies(p -> assertThat(p.path("detail").path("photo").asText()).isEqualTo("removed"));
        // The one who made the change is told too (their other devices show the line).
        assertThat(updates(owner)).isNotEmpty();
    }
}
