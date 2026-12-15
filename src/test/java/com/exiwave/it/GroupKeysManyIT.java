package com.exiwave.it;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * 13 Dec (owner: "in groups some messages don't decrypt, and some don't show at all for a few members - only in
 * groups"). Root cause: one key fetch per member per message, limited to 120 per 10 minutes - an active group ran
 * out and the app skipped members (E1). Now: one request for the whole group, and a higher single-fetch limit.
 */
class GroupKeysManyIT extends AbstractIT {
    @Autowired JdbcTemplate jdbc;

    private void join(String groupId, Session s) {
        jdbc.update("insert into group_member (id, group_id, user_id, role, joined_at) values (?, ?::uuid, ?, 'MEMBER', now()) on conflict (group_id, user_id) do nothing",
                UUID.randomUUID(), groupId, s.userId());
    }

    @Test
    void wholeGroupInOneRequest_privacyAndBlocksRespected() throws Exception {
        Session me = signUp(), a = signUp(), b = signUp(), c = signUp(), outsider = signUp();
        String g = data(postJson("/api/v1/groups", me, Map.of("name", "Exi Stars")).andExpect(status(200)).andReturn()).get("id").asText();
        for (Session s : List.of(a, b, c)) join(g, s);
        // b accepts nobody one-to-one (like Time rules / "who can message me"): still a group member.
        patchJson("/api/v1/privacy/policy", b, Map.of("messageBase", "NOBODY")).andExpect(status(200));
        // Someone outside the group who accepts nobody: denied (exactly as the one-person fetch would be).
        patchJson("/api/v1/privacy/policy", outsider, Map.of("messageBase", "NOBODY")).andExpect(status(200));
        putJson("/api/v1/contacts/blocks/" + me.userId(), c, Map.of()).andExpect(status(200)); // c blocked me

        JsonNode r = data(postJson("/api/v1/messages/keys", me, Map.of("userIds", List.of(a.userId(), b.userId(), c.userId(), outsider.userId(), me.userId(), a.userId())))
                .andExpect(status(200)).andReturn());
        List<String> got = new ArrayList<>();
        r.get("users").forEach((u) -> got.add(u.get("userId").asText()));
        assertThat(got).containsExactlyInAnyOrder(a.userId().toString(), b.userId().toString(), me.userId().toString());
        List<String> denied = new ArrayList<>();
        r.get("denied").forEach((u) -> denied.add(u.asText()));
        assertThat(denied).containsExactlyInAnyOrder(c.userId().toString(), outsider.userId().toString());

        postJson("/api/v1/messages/keys", me, Map.of("userIds", List.of())).andExpect(status(400));
        List<UUID> tooMany = new ArrayList<>();
        for (int i = 0; i < 513; i++) tooMany.add(UUID.randomUUID());
        postJson("/api/v1/messages/keys", me, Map.of("userIds", tooMany)).andExpect(status(400));
    }

    @Test
    void anActiveGroupNoLongerRunsOutOfKeyFetches() throws Exception {
        Session me = signUp(), a = signUp();
        String g = data(postJson("/api/v1/groups", me, Map.of("name", "Busy")).andExpect(status(200)).andReturn()).get("id").asText();
        join(g, a);
        // Older apps: one fetch per member per message. 150 fetches in a row used to fail after 120.
        for (int i = 0; i < 150; i++) getAs("/api/v1/messages/keys/" + a.userId(), me).andExpect(status(200));
        // New apps: one request per message for the whole group.
        for (int i = 0; i < 150; i++) postJson("/api/v1/messages/keys", me, Map.of("userIds", List.of(a.userId(), me.userId()))).andExpect(status(200));
    }
}
