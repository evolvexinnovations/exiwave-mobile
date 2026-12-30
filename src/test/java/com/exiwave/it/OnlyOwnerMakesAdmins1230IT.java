package com.exiwave.it;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

import java.util.List;
import java.util.Map;
import java.util.UUID;

/** 30 Dec (owner): an admin the owner made can't make other members admin — in groups and in circles. */
class OnlyOwnerMakesAdmins1230IT extends AbstractIT {
    @Autowired JdbcTemplate jdbc;

    private void join(String group, Session s) {
        jdbc.update("insert into group_member (id, group_id, user_id, role, joined_at) values (?, ?::uuid, ?, 'MEMBER', now()) on conflict (group_id, user_id) do nothing",
                UUID.randomUUID(), group, s.userId());
    }

    @Test
    void group_adminCannotPromote_ownerCan() throws Exception {
        Session owner = signUp(), b = signUp(), c = signUp();
        String g = data(postJson("/api/v1/groups", owner, Map.of("name", "Team", "inviteUserIds", List.of(b.userId(), c.userId()))).andExpect(status(200)).andReturn()).get("id").asText();
        join(g, b); join(g, c);
        putJson("/api/v1/groups/" + g + "/members/" + b.userId() + "/role", owner, Map.of("role", "ADMIN")).andExpect(status(200));
        putJson("/api/v1/groups/" + g + "/members/" + c.userId() + "/role", b, Map.of("role", "ADMIN")).andExpect(status(403));
        putJson("/api/v1/groups/" + g + "/members/" + c.userId() + "/role", b, Map.of("role", "OWNER")).andExpect(status(403));
        putJson("/api/v1/groups/" + g + "/members/" + c.userId() + "/role", owner, Map.of("role", "ADMIN")).andExpect(status(200));
    }

    @Test
    void circle_adminCannotMakeAdmins() throws Exception {
        Session owner = signUp(), b = signUp(), c = signUp();
        String id = data(postJson("/api/v1/circles", owner, Map.of("name", "Evolve")).andExpect(status(200)).andReturn()).get("id").asText();
        postJson("/api/v1/circles/" + id + "/invites", owner, Map.of("userIds", List.of(b.userId(), c.userId()))).andExpect(status(200));
        putJson("/api/v1/circles/" + id + "/members/" + b.userId() + "/role?role=ADMIN", owner, Map.of()).andExpect(status(200));
        putJson("/api/v1/circles/" + id + "/members/" + c.userId() + "/role?role=ADMIN", b, Map.of()).andExpect(status(403));
        putJson("/api/v1/circles/" + id + "/members/" + c.userId() + "/role?role=OWNER", b, Map.of()).andExpect(status(403));
    }
}
