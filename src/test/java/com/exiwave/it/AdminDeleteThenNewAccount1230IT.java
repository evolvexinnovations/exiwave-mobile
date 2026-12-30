package com.exiwave.it;

import com.exiwave.connect.domain.ConnectEnums.PlatformRole;
import com.exiwave.connect.domain.PlatformAdmin;
import com.exiwave.connect.domain.ConnectRepositories;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

import java.time.Instant;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * 30 Dec (owner): a super admin can delete a person's account, and if that person signs up again with the same number
 * they get a brand-new, empty account — new id, no name, username, photo settings, groups or contacts from before.
 */
class AdminDeleteThenNewAccount1230IT extends AbstractIT {

    @Autowired ConnectRepositories.PlatformAdmins platformAdmins;
    @Autowired JdbcTemplate jdbc;

    private JsonNode ok(org.springframework.test.web.servlet.ResultActions r) throws Exception {
        var res = r.andReturn().getResponse();
        assertThat(res.getStatus()).as(res.getContentAsString()).isEqualTo(200);
        return json.readTree(res.getContentAsString()).get("data");
    }

    @Test
    void deletedByAdminThenSameNumberGetsAFreshAccount() throws Exception {
        Session staff = signUp(), friend = signUp(), person = signUp();
        platformAdmins.save(new PlatformAdmin(staff.userId(), PlatformRole.SUPER_ADMIN, null, Instant.now()));

        // the old account has a name, a username, and is in a group
        ok(patchJson("/api/v1/users/me", person, Map.of("displayName", "Old Name 1230", "about", "old about")));
        String handle = "oldhandle" + (System.nanoTime() % 100000);
        ok(putJson("/api/v1/users/me/username", person, Map.of("username", handle)));
        String group = ok(postJson("/api/v1/groups", friend, Map.of("name", "Friends 1230", "description", "",
                "inviteUserIds", java.util.List.of(person.userId().toString())))).get("id").asText();

        // super admin deletes it (needs a reason and DELETE typed)
        ok(postJson("/api/v1/admin/users/" + person.userId() + "/delete", staff, Map.of("reason", "asked by the person", "confirm", "DELETE")));
        assertThat(jdbc.queryForObject("select state from app_user where id = ?", String.class, person.userId())).isEqualTo("DELETED");
        // the old session no longer works
        assertThat(getAs("/api/v1/users/me", person).andReturn().getResponse().getStatus()).isEqualTo(401);

        // the same number signs up again: a NEW account
        Session again = signIn(person.phone(), null);
        assertThat(again.userId()).isNotEqualTo(person.userId());
        JsonNode me = ok(getAs("/api/v1/users/me", again));
        assertThat(me.path("displayName").asText("")).doesNotContain("Old Name 1230");
        assertThat(me.path("about").asText("")).doesNotContain("old about");
        assertThat(me.path("username").isMissingNode() || me.path("username").isNull() || me.path("username").asText().isEmpty()).isTrue();
        // not in the old group, and the old username is free to take again
        assertThat(jdbc.queryForObject("select count(*) from group_member where group_id = ?::uuid and user_id = ?", Integer.class, group, again.userId())).isZero();
        ok(putJson("/api/v1/users/me/username", again, Map.of("username", handle)));
        // exactly one live account holds the number
        assertThat(jdbc.queryForObject("select count(*) from app_user where phone_e164 = ? and state <> 'DELETED'", Integer.class, person.phone())).isEqualTo(1);
    }
}
