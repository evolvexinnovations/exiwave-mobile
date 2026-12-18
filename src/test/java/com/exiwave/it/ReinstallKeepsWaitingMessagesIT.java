package com.exiwave.it;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;

import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * 18 Dec (owner: "when I uninstall and install the app, messages sent meanwhile are missing"): signing in on a new phone
 * revokes the old one (single-device rule). Messages still waiting for the old phone now move to the new phone, without
 * the old phone's ciphertext, so the app shows "Waiting for this message" and asks the sender to send it again -
 * instead of the messages being dropped.
 */
class ReinstallKeepsWaitingMessagesIT extends AbstractIT {

    private JsonNode send(Session from, Session to, String cid) throws Exception {
        Map<String, Object> per = new HashMap<>();
        per.put(to.deviceId().toString(), "c2VhbGVk");
        return data(postJson("/api/v1/messages/direct", from, Map.of("recipientUserId", to.userId(), "clientMessageId", cid,
                "contentType", "text", "ciphertext", "ZTJlZQ==", "deviceCiphertexts", per)).andExpect(status(200)).andReturn());
    }

    private List<JsonNode> sync(Session s) throws Exception {
        List<JsonNode> out = new ArrayList<>();
        data(getAs("/api/v1/messages/sync?limit=200", s).andExpect(status(200)).andReturn()).get("envelopes").forEach(out::add);
        return out;
    }

    @Test
    void waitingMessagesMoveToTheNewPhone() throws Exception {
        Session a = signUp(), b = signUp();
        postJson("/api/v1/contacts", a, Map.of("userId", b.userId())).andReturn();
        postJson("/api/v1/contacts", b, Map.of("userId", a.userId())).andReturn();
        String cid = "re-" + UUID.randomUUID();
        String envelopeId = send(a, b, cid).get("envelopeId").asText();

        // b reinstalls: a new sign-in = a new device; the old one is signed out.
        Session b2 = signIn(b.phone(), null);
        assertThat(b2.deviceId()).isNotEqualTo(b.deviceId());

        List<JsonNode> got = sync(b2);
        JsonNode env = got.stream().filter(e -> envelopeId.equals(e.get("envelopeId").asText())).findFirst().orElseThrow();
        assertThat(env.get("clientMessageId").asText()).isEqualTo(cid);
        // The old phone's sealed copy is not handed over (it can't be opened here): the shared marker is.
        assertThat(env.get("ciphertext").asText()).isEqualTo("ZTJlZQ==");
    }

    @Test
    void aWebLinkDoesNotTakeThePhonesMessages() throws Exception {
        Session a = signUp(), b = signUp();
        postJson("/api/v1/contacts", a, Map.of("userId", b.userId())).andReturn();
        postJson("/api/v1/contacts", b, Map.of("userId", a.userId())).andReturn();
        String envelopeId = send(a, b, "re-" + UUID.randomUUID()).get("envelopeId").asText();
        signIn(b.phone(), null, "WEB");
        assertThat(sync(b).stream().anyMatch(e -> envelopeId.equals(e.get("envelopeId").asText()))).isTrue();
    }
}
