package com.exiwave.it;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;

import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

/**
 * 5 Dec (owner: "few messages are not displaying in web and mobile"). A sender with an old device list used to
 * leave a recipient's new device with nothing it could read. With "X-Device-Check: 1" the server now says which
 * person's devices were missed; without the header (old apps, the app's own second try) it behaves as before.
 */
class StaleDevicesIT extends AbstractIT {
    private static final String MARK = Base64.getEncoder().encodeToString("e2ee".getBytes());
    private static final String CT = Base64.getEncoder().encodeToString("sealed".getBytes());

    private void publish(Session s) throws Exception {
        putJson("/api/v1/devices/me/keys", s, Map.of("identityKey", "ik-" + s.deviceId(), "signedPrekey", "spk-" + s.deviceId(), "oneTimePrekeys", List.of())).andExpect(status(200));
    }

    private ResultActions send(String path, Session as, Map<String, Object> body, boolean check) throws Exception {
        var b = post(path).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body));
        if (check) b = b.header("X-Device-Check", "1");
        return mvc.perform(auth(b, as));
    }

    private Map<String, Object> direct(Session to, String cid, Map<String, String> per) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("recipientUserId", to.userId()); m.put("clientMessageId", cid); m.put("contentType", "text"); m.put("ciphertext", MARK); m.put("deviceCiphertexts", per);
        return m;
    }

    @Test
    void aMissedDeviceIsNamedAndTheFullSendGoesThrough() throws Exception {
        Session me = signUp(), friendPhone = signUp();
        publish(me); publish(friendPhone);
        Session friendWeb = signIn(friendPhone.phone(), null, "WEB");
        publish(friendWeb);                                   // set up after I fetched their keys

        // I only know the phone: refused, naming the friend.
        JsonNode err = json.readTree(send("/api/v1/messages/direct", me, direct(friendPhone, "c1", Map.of(friendPhone.deviceId().toString(), CT)), true)
                .andExpect(status(409)).andReturn().getResponse().getContentAsString());
        assertThat(err.toString()).contains("STALE_DEVICES").contains(friendPhone.userId().toString());

        // Fresh keys → every device covered → accepted; the web device gets its own copy.
        send("/api/v1/messages/direct", me, direct(friendPhone, "c1", Map.of(friendPhone.deviceId().toString(), CT, friendWeb.deviceId().toString(), CT)), true).andExpect(status(200));

        // The second try without the header is never refused (one broken device can't block a message).
        send("/api/v1/messages/direct", me, direct(friendPhone, "c2", Map.of(friendPhone.deviceId().toString(), CT)), false).andExpect(status(200));
        // Old apps / plain sends: untouched.
        send("/api/v1/messages/direct", me, direct(friendPhone, "c3", Map.of()), true).andExpect(status(200));
    }

    @Test
    void myOwnOtherDevicesCountAndDevicesWithoutKeysDont() throws Exception {
        Session me = signUp(), friend = signUp();
        publish(me); publish(friend);
        Session myWeb = signIn(me.phone(), null, "WEB");
        publish(myWeb);
        signIn(friend.phone(), null, "WEB");                  // a friend device that never published keys: ignored
        send("/api/v1/messages/direct", me, direct(friend, "d1", Map.of(friend.deviceId().toString(), CT)), true).andExpect(status(409));
        send("/api/v1/messages/direct", me, direct(friend, "d1", Map.of(friend.deviceId().toString(), CT, myWeb.deviceId().toString(), CT)), true).andExpect(status(200));
    }

    @Test
    void groupsToo() throws Exception {
        Session me = signUp(), a = signUp();
        publish(me); publish(a);
        String g = data(postJson("/api/v1/groups", me, Map.of("name", "G", "inviteUserIds", List.of(a.userId()))).andExpect(status(200)).andReturn()).get("id").asText();
        jdbcInsertMember(g, a);
        Session aWeb = signIn(a.phone(), null, "WEB");
        publish(aWeb);
        Map<String, Object> body = new LinkedHashMap<>(Map.of("groupId", g, "clientMessageId", "g1", "contentType", "text", "ciphertext", MARK,
                "deviceCiphertexts", Map.of(a.deviceId().toString(), CT)));
        send("/api/v1/messages/group", me, body, true).andExpect(status(409));
        body.put("deviceCiphertexts", Map.of(a.deviceId().toString(), CT, aWeb.deviceId().toString(), CT));
        send("/api/v1/messages/group", me, body, true).andExpect(status(200));
    }

    @org.springframework.beans.factory.annotation.Autowired org.springframework.jdbc.core.JdbcTemplate jdbc;
    private void jdbcInsertMember(String g, Session s) {
        jdbc.update("insert into group_member (id, group_id, user_id, role, joined_at) values (?, ?::uuid, ?, 'MEMBER', now()) on conflict (group_id, user_id) do nothing",
                java.util.UUID.randomUUID(), g, s.userId());
    }
}
