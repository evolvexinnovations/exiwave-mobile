package com.exiwave.it;

import org.junit.jupiter.api.Test;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * 12 Dec (owner: "in groups still messages are not decrypting" - every failed one arrived before 10:30 am, the start
 * of her Time rules window). Group messages are allowed by membership, but encrypting one for a member needs that
 * member's keys, and fetching them used the one-to-one rules. Members of a group can now always fetch each other's
 * keys; a block still stops it, and outside a shared group the one-to-one rules still apply.
 */
class GroupKeysIgnoreContactRulesIT extends AbstractIT {
    @org.springframework.beans.factory.annotation.Autowired org.springframework.jdbc.core.JdbcTemplate jdbc;

    @Test
    void groupMembersGetKeysWhateverTheOneToOneRules_blocksStillWin() throws Exception {
        Session me = signUp(), friend = signUp(), stranger = signUp();
        // Already in a group together (as in the owner's "Exi Stars"); THEN one-to-one contact is restricted:
        // "Who can message me: nobody" refuses it the same way Time rules do outside the window.
        String groupId = data(postJson("/api/v1/groups", friend, Map.of("name", "Exi Stars")).andExpect(status(200)).andReturn()).get("id").asText();
        jdbc.update("insert into group_member (id, group_id, user_id, role, joined_at) values (?, ?::uuid, ?, 'MEMBER', now()) on conflict (group_id, user_id) do nothing",
                java.util.UUID.randomUUID(), groupId, me.userId());
        Session other = signUp();
        patchJson("/api/v1/privacy/policy", me, Map.of("messageBase", "NOBODY")).andExpect(status(200));
        getAs("/api/v1/messages/keys/" + me.userId(), other).andExpect(status(403));    // no shared group: the rules apply
        assertThat(data(getAs("/api/v1/messages/keys/" + me.userId(), friend).andExpect(status(200)).andReturn()).get("devices").isArray()).isTrue();

        getAs("/api/v1/messages/keys/" + me.userId(), stranger).andExpect(status(403));  // still private to everyone else

        putJson("/api/v1/contacts/blocks/" + friend.userId(), me, Map.of()).andExpect(status(200));
        getAs("/api/v1/messages/keys/" + me.userId(), friend).andExpect(status(403));    // a block always wins
    }
}
