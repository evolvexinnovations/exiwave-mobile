package com.exiwave.it;

import com.exiwave.official.OfficialAccount;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/** 15 Dec (tester TC5): the official ExiWave updates account only broadcasts — it can never be added to a group. */
class OfficialNotInGroupsIT extends AbstractIT {
    @Autowired JdbcTemplate jdbc;

    @Test
    void officialAccountIsSkippedWhenCreatingOrInviting() throws Exception {
        Session me = signUp(), friend = signUp();
        String official = OfficialAccount.USER_ID.toString();
        String g = data(postJson("/api/v1/groups", me, Map.of("name", "Team", "inviteUserIds", List.of(official, friend.userId().toString())))
                .andExpect(status(200)).andReturn()).get("id").asText();
        JsonNode r = data(postJson("/api/v1/groups/" + g + "/invites", me, Map.of("userIds", List.of(official))).andExpect(status(200)).andReturn());
        assertThat(r.get("skipped").asInt()).isEqualTo(1);
        Integer n = jdbc.queryForObject("select count(*) from group_member where group_id = ?::uuid and user_id = ?", Integer.class, g, OfficialAccount.USER_ID);
        assertThat(n).isZero();
        Integer pending = jdbc.queryForObject("select count(*) from group_invite where group_id = ?::uuid and invitee_id = ?", Integer.class, g, OfficialAccount.USER_ID);
        assertThat(pending).isZero();
    }
}
