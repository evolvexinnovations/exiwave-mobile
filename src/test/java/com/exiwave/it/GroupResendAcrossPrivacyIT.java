package com.exiwave.it;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

import java.util.Map;
import java.util.UUID;

/**
 * 12 Dec (owner: "whether it is older version or new version messages should be visible - in few mobiles it is visible
 * in few it is not"). An unreadable group message is recovered with a direct "resend" request and a direct copy back.
 * Between group members whose one-to-one privacy refuses each other, both are now accepted - and nothing else is.
 */
class GroupResendAcrossPrivacyIT extends AbstractIT {
    @Autowired JdbcTemplate jdbc;

    private org.springframework.test.web.servlet.ResultActions direct(Session from, Session to, String contentType) throws Exception {
        return postJson("/api/v1/messages/direct", from, Map.of("recipientUserId", to.userId(), "clientMessageId", "gr-" + UUID.randomUUID(),
                "contentType", contentType, "ciphertext", "ZTJlZQ==", "deviceCiphertexts", Map.of()));
    }

    @Test
    void membersCanAskForAndSendBackACopy_otherwisePrivacyStillApplies() throws Exception {
        Session me = signUp(), friend = signUp(), stranger = signUp();
        String groupId = data(postJson("/api/v1/groups", friend, Map.of("name", "Exi Stars")).andExpect(status(200)).andReturn()).get("id").asText();
        jdbc.update("insert into group_member (id, group_id, user_id, role, joined_at) values (?, ?::uuid, ?, 'MEMBER', now()) on conflict (group_id, user_id) do nothing",
                UUID.randomUUID(), groupId, me.userId());
        // Neither accepts one-to-one messages from the other (as Time rules outside the window, or "nobody").
        for (Session s : new Session[] { me, friend }) patchJson("/api/v1/privacy/policy", s, Map.of("messageBase", "NOBODY")).andExpect(status(200));

        direct(friend, me, "text").andExpect(status(403));          // an ordinary direct message: privacy applies
        direct(me, friend, "resend").andExpect(status(200));        // my phone asks the sender for a copy
        direct(friend, me, "text").andExpect(status(200));          // the copy comes back (any app version)
        direct(friend, me, "text").andExpect(status(403));          // one copy per request, not an open door
        direct(friend, me, "reaction").andExpect(status(403));      // only message copies, not other controls

        direct(stranger, me, "resend").andExpect(status(403));      // not in a group together
        putJson("/api/v1/contacts/blocks/" + friend.userId(), me, Map.of()).andExpect(status(200));
        direct(me, friend, "resend").andExpect(status(403));        // a block always wins
    }
}
