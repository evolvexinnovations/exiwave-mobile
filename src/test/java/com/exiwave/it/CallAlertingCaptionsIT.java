package com.exiwave.it;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/** Remote alerting (ringback), per-speaker caption consent, caption translation authz, quality reports. */
class CallAlertingCaptionsIT extends AbstractIT {

    @Test
    void remoteAlerting_isCalleeOnly_andIdempotent() throws Exception {
        Session a = signUp(), b = signUp(), eve = signUp();
        postJson("/api/v1/contacts", b, Map.of("userId", a.userId())).andExpect(status(200));
        String id = data(postJson("/api/v1/calls", a, Map.of("calleeId", b.userId(), "media", "AUDIO")).andExpect(status(200)).andReturn()).get("id").asText();
        JsonNode before = data(getAs("/api/v1/calls/" + id, a).andReturn());
        assertThat(before.path("alertedAt").isNull() || before.path("alertedAt").isMissingNode()).as("not alerted until a callee device rings").isTrue();
        postJson("/api/v1/calls/" + id + "/ringing", a).andExpect(status(403));     // the caller can't fake it
        postJson("/api/v1/calls/" + id + "/ringing", eve).andExpect(status(403));
        String at = data(postJson("/api/v1/calls/" + id + "/ringing", b).andExpect(status(200)).andReturn()).get("alertedAt").asText();
        assertThat(at).isNotBlank();
        // duplicate ringing reports (socket + push) don't move the timestamp
        assertThat(data(postJson("/api/v1/calls/" + id + "/ringing", b).andExpect(status(200)).andReturn()).get("alertedAt").asText()).isEqualTo(at);
        postJson("/api/v1/calls/" + id + "/end", a).andExpect(status(200));
        postJson("/api/v1/calls/" + id + "/ringing", b).andExpect(status(409));       // ended calls can't ring
    }

    @Test
    void captionTranslation_requiresConnectedCall_participant_andSpeakerConsent() throws Exception {
        Session a = signUp(), b = signUp(), eve = signUp();
        postJson("/api/v1/contacts", b, Map.of("userId", a.userId())).andExpect(status(200));
        String id = data(postJson("/api/v1/calls", a, Map.of("calleeId", b.userId(), "media", "AUDIO")).andReturn()).get("id").asText();
        Map<String, Object> seg = Map.of("text", "Nenu vastunnanu", "to", "en", "from", "te");
        // still ringing → no captions yet
        postJson("/api/v1/calls/" + id + "/captions/translate", a, seg).andExpect(status(409));
        postJson("/api/v1/calls/" + id + "/accept", b).andExpect(status(200));
        postJson("/api/v1/calls/" + id + "/connected", a).andExpect(status(200));
        // B never agreed to have their speech captioned → A cannot translate B's words
        postJson("/api/v1/calls/" + id + "/captions/translate", a, seg).andExpect(status(403));
        // outsiders: neither consent nor translation
        putJson("/api/v1/calls/" + id + "/captions/consent", eve, Map.of("share", true)).andExpect(status(403));
        postJson("/api/v1/calls/" + id + "/captions/translate", eve, seg).andExpect(status(403));
        // B opts in
        JsonNode bv = data(putJson("/api/v1/calls/" + id + "/captions/consent", b, Map.of("share", true)).andExpect(status(200)).andReturn());
        assertThat(bv.get("myCaptionsConsent").asBoolean()).isTrue();
        assertThat(bv.get("peerCaptionsConsent").asBoolean()).isFalse();
        assertThat(data(getAs("/api/v1/calls/" + id, a).andReturn()).get("peerCaptionsConsent").asBoolean()).isTrue();
        JsonNode tr = data(postJson("/api/v1/calls/" + id + "/captions/translate", a, seg).andExpect(status(200)).andReturn());
        assertThat(tr.get("to").asText()).isEqualTo("en");
        assertThat(tr.has("translated")).isTrue();
        assertThat(tr.get("text").asText()).isNotBlank();    // original when the translator is unavailable (translated=false)
        // B's consent does not let B translate A's words
        postJson("/api/v1/calls/" + id + "/captions/translate", b, seg).andExpect(status(403));
        // B withdraws: immediately enforced
        putJson("/api/v1/calls/" + id + "/captions/consent", b, Map.of("share", false)).andExpect(status(200));
        postJson("/api/v1/calls/" + id + "/captions/translate", a, seg).andExpect(status(403));
        // validation: unsupported language code shape
        postJson("/api/v1/calls/" + id + "/captions/translate", a, Map.of("text", "x", "to", "English")).andExpect(status(400));
        postJson("/api/v1/calls/" + id + "/end", a).andExpect(status(200));
    }

    @Test
    void calleeOnAPhoneCall_endsTheCallAsBusy_byDeclineOrFromThePush() throws Exception {
        Session a = signUp(), b = signUp(), eve = signUp();
        postJson("/api/v1/contacts", b, Map.of("userId", a.userId())).andExpect(status(200));
        // App running: decline with reason BUSY → the caller sees BUSY ("On another call")
        String id = data(postJson("/api/v1/calls", a, Map.of("calleeId", b.userId(), "media", "AUDIO")).andReturn()).get("id").asText();
        postJson("/api/v1/calls/" + id + "/decline", b, Map.of("reason", "NOPE")).andExpect(status(400));
        assertThat(data(postJson("/api/v1/calls/" + id + "/decline", b, Map.of("reason", "BUSY")).andExpect(status(200)).andReturn()).get("endReason").asText()).isEqualTo("BUSY");
        // a plain decline is still DECLINED
        String id2 = data(postJson("/api/v1/calls", a, Map.of("calleeId", b.userId(), "media", "AUDIO")).andReturn()).get("id").asText();
        assertThat(data(postJson("/api/v1/calls/" + id2 + "/decline", b).andExpect(status(200)).andReturn()).get("endReason").asText()).isEqualTo("DECLINED");
        // App closed: the phone answers from the push with the signed token, no login
        String id3 = data(postJson("/api/v1/calls", a, Map.of("calleeId", b.userId(), "media", "AUDIO")).andReturn()).get("id").asText();
        String good = com.exiwave.calls.CallService.busyTokenForTest("test-pepper-test-pepper", java.util.UUID.fromString(id3), b.userId());
        String forged = com.exiwave.calls.CallService.busyTokenForTest("test-pepper-test-pepper", java.util.UUID.fromString(id3), eve.userId());
        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post("/api/v1/public/calls/" + id3 + "/busy")
                .contentType("application/json").content(json.writeValueAsString(Map.of("token", forged)))).andExpect(status(200));
        assertThat(data(getAs("/api/v1/calls/" + id3, a).andReturn()).get("state").asText()).isEqualTo("RINGING"); // wrong token: nothing changes
        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post("/api/v1/public/calls/" + id3 + "/busy")
                .contentType("application/json").content(json.writeValueAsString(Map.of("token", good)))).andExpect(status(200));
        JsonNode v = data(getAs("/api/v1/calls/" + id3, a).andReturn());
        assertThat(v.get("state").asText()).isEqualTo("ENDED");
        assertThat(v.get("endReason").asText()).isEqualTo("BUSY");
    }

    @Test
    void qualityReports_areParticipantOnly_andValidated() throws Exception {
        Session a = signUp(), b = signUp(), eve = signUp();
        postJson("/api/v1/contacts", b, Map.of("userId", a.userId())).andExpect(status(200));
        String id = data(postJson("/api/v1/calls", a, Map.of("calleeId", b.userId(), "media", "AUDIO")).andReturn()).get("id").asText();
        Map<String, Object> ok = Map.of("transport", "livekit", "codec", "opus", "candidateType", "relay", "rttMs", 84.0, "jitterMs", 6.5,
                "packetLossPct", 0.4, "bitrateKbps", 32.0, "reconnects", 1, "setupMs", 2100);
        postJson("/api/v1/calls/" + id + "/quality", a, ok).andExpect(status(200));
        postJson("/api/v1/calls/" + id + "/quality", eve, ok).andExpect(status(404));
        postJson("/api/v1/calls/" + id + "/quality", a, Map.of("codec", "<script>")).andExpect(status(400));
        postJson("/api/v1/calls/" + id + "/quality", a, Map.of("packetLossPct", 400.0)).andExpect(status(400));
        postJson("/api/v1/calls/" + id + "/end", a).andExpect(status(200));
        postJson("/api/v1/calls/" + id + "/quality", b, Map.of("transport", "p2p")).andExpect(status(200)); // after the call ends too
    }
}
