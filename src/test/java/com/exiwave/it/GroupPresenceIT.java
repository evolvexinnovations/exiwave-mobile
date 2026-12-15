package com.exiwave.it;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * 15 Dec (owner): online / last seen in groups. One call returns every other member's presence, each filtered by
 * that member's own privacy exactly like a 1:1 chat; blocked people and outsiders see nothing.
 */
class GroupPresenceIT extends AbstractIT {
    @Autowired JdbcTemplate jdbc;

    private void join(String groupId, Session s) {
        jdbc.update("insert into group_member (id, group_id, user_id, role, joined_at) values (?, ?::uuid, ?, 'MEMBER', now()) on conflict (group_id, user_id) do nothing",
                UUID.randomUUID(), groupId, s.userId());
    }

    @Test
    void everyMemberFollowsTheirOwnPrivacy_outsidersGetNothing() throws Exception {
        Session me = signUp(), open = signUp(), hidden = signUp(), defaults = signUp(), blocker = signUp(), outsider = signUp();
        String g = data(postJson("/api/v1/groups", me, Map.of("name", "Presence")).andExpect(status(200)).andReturn()).get("id").asText();
        for (Session s : List.of(open, hidden, defaults, blocker)) join(g, s);
        jdbc.update("update device set last_seen_at = now() - interval '5 minutes' where user_id in (?, ?, ?, ?)", open.userId(), hidden.userId(), defaults.userId(), blocker.userId());
        patchJson("/api/v1/privacy/presence", open, Map.of("lastSeen", "EVERYONE")).andExpect(status(200));
        patchJson("/api/v1/privacy/presence", hidden, Map.of("lastSeen", "NOBODY")).andExpect(status(200));
        patchJson("/api/v1/privacy/presence", blocker, Map.of("lastSeen", "EVERYONE")).andExpect(status(200));
        putJson("/api/v1/contacts/blocks/" + me.userId(), blocker, Map.of()).andExpect(status(200));

        JsonNode list = data(getAs("/api/v1/groups/" + g + "/presence", me).andExpect(status(200)).andReturn());
        Map<String, JsonNode> by = new HashMap<>();
        list.forEach((p) -> by.put(p.get("userId").asText(), p));
        assertThat(by).doesNotContainKey(me.userId().toString()).hasSize(4);
        // opened to everyone: online flag + last seen
        assertThat(by.get(open.userId().toString()).path("online").isBoolean()).isTrue();
        assertThat(by.get(open.userId().toString()).path("lastSeenAt").isTextual()).isTrue();
        // nobody / defaults (contacts only, we aren't contacts) / blocked me: hidden
        for (Session s : List.of(hidden, defaults, blocker)) {
            JsonNode p = by.get(s.userId().toString());
            assertThat(p.path("online").isNull() || p.path("online").isMissingNode()).as("online hidden").isTrue();
            assertThat(p.path("lastSeenAt").isNull() || p.path("lastSeenAt").isMissingNode()).as("last seen hidden").isTrue();
        }
        // the same answer as the one-person endpoint
        JsonNode single = data(getAs("/api/v1/presence/" + open.userId(), me).andReturn());
        assertThat(single.get("lastSeenAt").asText()).isEqualTo(by.get(open.userId().toString()).get("lastSeenAt").asText());

        getAs("/api/v1/groups/" + g + "/presence", outsider).andExpect(status(404));
        getAs("/api/v1/groups/" + UUID.randomUUID() + "/presence", me).andExpect(status(404));
    }
}
