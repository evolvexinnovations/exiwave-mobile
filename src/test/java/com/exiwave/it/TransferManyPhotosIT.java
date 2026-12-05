package com.exiwave.it;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

/**
 * 5 Dec (owner): "after continuously sending images now we are unable to send any image — it shows failed".
 * Photos that uploaded fine and wait in a group for downloads must not block the next photo, and uploads cut off
 * by a bad connection must not block forever either.
 */
class TransferManyPhotosIT extends AbstractIT {
    @Autowired JdbcTemplate jdbc;

    private String create(Session s, String groupId) throws Exception {
        return data(postJson("/api/v1/transfers", s, Map.of("groupId", groupId, "fileName", "p.jpg", "contentType", "image/jpeg", "size", 3))
                .andExpect(status(200)).andReturn()).get("id").asText();
    }

    @Test
    void sixtyGroupPhotosInARowAllGoThrough() throws Exception {
        Session me = signUp(), friend = signUp();
        String g = data(postJson("/api/v1/groups", me, Map.of("name", "Trip", "inviteUserIds", List.of(friend.userId()))).andExpect(status(200)).andReturn()).get("id").asText();
        for (int i = 0; i < 60; i++) {
            String id = create(me, g);
            mvc.perform(auth(put("/api/v1/transfers/" + id + "/content").contentType(MediaType.APPLICATION_OCTET_STREAM).content(new byte[] {1, 2, 3}), me)).andExpect(status(200));
        }
        Integer ready = jdbc.queryForObject("select count(*) from transfer_session where sender_id = ? and state = 'READY'", Integer.class, me.userId());
        assertThat(ready).isEqualTo(60);   // all delivered, still waiting for the group — and none refused
    }

    @Test
    void abandonedUploadsMakeRoomButFreshOnesStillCount() throws Exception {
        Session me = signUp(), friend = signUp();
        String g = data(postJson("/api/v1/groups", me, Map.of("name", "Net", "inviteUserIds", List.of(friend.userId()))).andExpect(status(200)).andReturn()).get("id").asText();
        for (int i = 0; i < 50; i++) create(me, g);   // 50 uploads started, no bytes (connection dropped)
        // Fresh (just now): the 51st is refused — politely, as "try again", not a hard error.
        postJson("/api/v1/transfers", me, Map.of("groupId", g, "fileName", "p.jpg", "contentType", "image/jpeg", "size", 3)).andExpect(status(429));
        // 20 minutes later they count as abandoned: the next photo goes through and the old ones are cancelled.
        jdbc.update("update transfer_session set created_at = now() - interval '20 minutes' where sender_id = ? and state = 'CREATED'", me.userId());
        create(me, g);
        Integer cancelled = jdbc.queryForObject("select count(*) from transfer_session where sender_id = ? and state = 'CANCELLED'", Integer.class, me.userId());
        assertThat(cancelled).isEqualTo(50);
    }
}
