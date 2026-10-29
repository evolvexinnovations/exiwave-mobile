package com.exiwave.it;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/** A phone copies what it sends to the user's other devices (e.g. ExiWave Web), so it must be able to fetch their keys. */
class OwnDevicesKeysIT extends AbstractIT {
    private void publish(Session s, String tag) throws Exception {
        putJson("/api/v1/devices/me/keys", s, Map.of("identityKey", "ik-" + tag, "signedPrekey", "spk-" + tag, "oneTimePrekeys", List.of("otk-" + tag + "-1"))).andExpect(status(200));
    }

    @Test
    void ownOtherDevicesAreReturned_neverTheCallingDevice_andItsPrekeysAreNotConsumed() throws Exception {
        Session phone = signUp();
        Session web = signIn(phone.phone(), null, "WEB");
        publish(phone, "phone");
        publish(web, "web");

        JsonNode mine = data(getAs("/api/v1/messages/keys/" + phone.userId(), phone).andExpect(status(200)).andReturn());
        assertThat(mine.get("devices")).hasSize(1);
        assertThat(mine.get("devices").get(0).get("deviceId").asText()).isEqualTo(web.deviceId().toString());

        // The phone's own one-time prekey is still there for real senders.
        Session friend = signUp();
        postJson("/api/v1/contacts", friend, Map.of("userId", phone.userId())).andExpect(status(200));
        postJson("/api/v1/contacts", phone, Map.of("userId", friend.userId())).andExpect(status(200));
        JsonNode fromFriend = data(getAs("/api/v1/messages/keys/" + phone.userId(), friend).andExpect(status(200)).andReturn());
        boolean phoneOtkLeft = false;
        for (JsonNode d : fromFriend.get("devices")) if (d.get("deviceId").asText().equals(phone.deviceId().toString())) phoneOtkLeft = "otk-phone-1".equals(d.path("oneTimePrekey").asText());
        assertThat(phoneOtkLeft).isTrue();
    }
}
