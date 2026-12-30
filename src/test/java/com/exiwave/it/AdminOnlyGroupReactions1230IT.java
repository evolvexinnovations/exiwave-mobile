package com.exiwave.it;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * 30 Dec (owner: "in groups i am unable to react, it is showing you can't post — reactions are allowed, messages are
 * not"): in an "only admins can send messages" group a member may react, vote and answer an event, but not send.
 */
class AdminOnlyGroupReactions1230IT extends AbstractIT {
    @Autowired JdbcTemplate jdbc;

    private org.springframework.test.web.servlet.ResultActions send(Session s, String group, String type) throws Exception {
        return postJson("/api/v1/messages/group", s, Map.of("groupId", group, "clientMessageId", "ao-" + UUID.randomUUID(), "contentType", type, "ciphertext", "ZTJlZQ=="));
    }

    @Test
    void memberReactsVotesAnswers_butCannotSend() throws Exception {
        Session owner = signUp(), member = signUp(), outsider = signUp();
        String g = data(postJson("/api/v1/groups", owner, Map.of("name", "News", "inviteUserIds", List.of(member.userId()))).andExpect(status(200)).andReturn()).get("id").asText();
        jdbc.update("insert into group_member (id, group_id, user_id, role, joined_at) values (?, ?::uuid, ?, 'MEMBER', now()) on conflict (group_id, user_id) do nothing",
                UUID.randomUUID(), g, member.userId());
        patchJson("/api/v1/groups/" + g, owner, Map.of("onlyAdminsPost", true)).andExpect(status(200));

        send(member, g, "text").andExpect(status(403));
        send(member, g, "media").andExpect(status(403));
        send(member, g, "reaction").andExpect(status(200));
        send(member, g, "vote").andExpect(status(200));
        send(member, g, "rsvp").andExpect(status(200));
        send(owner, g, "text").andExpect(status(200));
        // not a member: still nothing
        send(outsider, g, "reaction").andExpect(status(403));
    }
}
