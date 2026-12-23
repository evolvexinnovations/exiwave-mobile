package com.exiwave.it;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;

import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

/** Two-step verification (WhatsApp's 6-digit PIN), end to end against real PostgreSQL + Redis. */
class TwoStepVerificationIT extends AbstractIT {

    /** OTP sign-in that returns the raw response (it may be a two-step challenge instead of a session). */
    private JsonNode otpSignIn(String phone, UUID deviceId) throws Exception {
        String ip = "10.77." + (int) (Math.random() * 250 + 1) + "." + (int) (Math.random() * 250 + 1);
        mvc.perform(post("/api/v1/auth/otp/request").with(r -> { r.setRemoteAddr(ip); return r; })
                .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(Map.of("phoneNumber", phone)))).andExpect(status(200));
        Map<String, Object> body = new HashMap<>(Map.of("phoneNumber", phone, "code", "123456", "device", Map.of("name", "New phone", "platform", "ANDROID", "appVersion", "1.0.0")));
        if (deviceId != null) body.put("deviceId", deviceId.toString());
        return data(mvc.perform(post("/api/v1/auth/otp/verify").with(r -> { r.setRemoteAddr(ip); return r; })
                .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body))).andExpect(status(200)).andReturn());
    }

    private org.springframework.test.web.servlet.ResultActions anon(String path, Object body) throws Exception {
        return mvc.perform(post(path).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body)));
    }

    @Test
    void pinGuardsNewPhones_rightPinSignsIn_wrongPinCounts() throws Exception {
        Session me = signUp();
        assertThat(data(getAs("/api/v1/users/me", me).andReturn()).get("twoStepEnabled").asBoolean()).isFalse();
        putJson("/api/v1/auth/two-step", me, Map.of("pin", "12345")).andExpect(status(400)); // must be 6 digits
        putJson("/api/v1/auth/two-step", me, Map.of("pin", "246810")).andExpect(status(200));
        assertThat(data(getAs("/api/v1/users/me", me).andReturn()).get("twoStepEnabled").asBoolean()).isTrue();
        assertThat(data(postJson("/api/v1/auth/two-step/check", me, Map.of("pin", "246810")).andReturn()).get("ok").asBoolean()).isTrue();
        assertThat(data(postJson("/api/v1/auth/two-step/check", me, Map.of("pin", "111111")).andReturn()).get("ok").asBoolean()).isFalse();

        // the SAME phone re-verifying its number is not asked
        JsonNode same = otpSignIn(me.phone(), me.deviceId());
        assertThat(same.hasNonNull("token")).isTrue();

        // a NEW phone gets a challenge, not a session
        JsonNode r = otpSignIn(me.phone(), null);
        assertThat(r.hasNonNull("token")).isFalse();
        String challenge = r.get("twoStep").get("challengeId").asText();

        anon("/api/v1/auth/two-step/verify", Map.of("challengeId", challenge, "pin", "000000")).andExpect(status(400));
        JsonNode ok = data(anon("/api/v1/auth/two-step/verify", Map.of("challengeId", challenge, "pin", "246810")).andExpect(status(200)).andReturn());
        assertThat(ok.get("token").asText()).isNotBlank();
        assertThat(ok.get("userId").asText()).isEqualTo(me.userId().toString());
        // a used challenge can't be replayed
        anon("/api/v1/auth/two-step/verify", Map.of("challengeId", challenge, "pin", "246810")).andExpect(status(400));

        // five wrong PINs burn the challenge even if the sixth is right
        String c2 = otpSignIn(me.phone(), null).get("twoStep").get("challengeId").asText();
        for (int i = 0; i < 5; i++) anon("/api/v1/auth/two-step/verify", Map.of("challengeId", c2, "pin", "99999" + i)).andExpect(status(400));
        anon("/api/v1/auth/two-step/verify", Map.of("challengeId", c2, "pin", "246810")).andExpect(status(400));
    }

    @Test
    void forgotPin_startsTheSevenDayWait_andTurningOffRemovesTheStep() throws Exception {
        Session me = signUp();
        putJson("/api/v1/auth/two-step", me, Map.of("pin", "135790")).andExpect(status(200));
        String c = otpSignIn(me.phone(), null).get("twoStep").get("challengeId").asText();
        JsonNode f = data(anon("/api/v1/auth/two-step/forgot", Map.of("challengeId", c)).andExpect(status(200)).andReturn());
        assertThat(f.get("resetAvailableAt").asText()).isNotBlank();
        // still guarded during the wait, and the challenge says when it ends
        JsonNode again = otpSignIn(me.phone(), null);
        assertThat(again.get("twoStep").get("resetAvailableAt").asText().substring(0, 19)).isEqualTo(f.get("resetAvailableAt").asText().substring(0, 19));

        // the owner (still signed in on the original phone? no — a new sign-in revoked it) can sign in with the PIN and turn it off
        JsonNode s = data(anon("/api/v1/auth/two-step/verify", Map.of("challengeId", again.get("twoStep").get("challengeId").asText(), "pin", "135790")).andReturn());
        Session fresh = new Session(me.userId(), UUID.fromString(s.get("deviceId").asText()), s.get("token").asText(), s.get("refreshToken").asText(), me.phone());
        // 21 Dec (tester row 21): off needs the PIN — the old PIN-less call is refused, a wrong PIN too.
        deleteAs("/api/v1/auth/two-step", fresh).andExpect(status(400));
        postJson("/api/v1/auth/two-step/off", fresh, Map.of("pin", "111111")).andExpect(status(400));
        assertThat(data(postJson("/api/v1/auth/two-step/check", fresh, Map.of("pin", "135790")).andReturn()).get("ok").asBoolean()).as("still on").isTrue();
        postJson("/api/v1/auth/two-step/off", fresh, Map.of("pin", "135790")).andExpect(status(200));
        assertThat(otpSignIn(me.phone(), null).hasNonNull("token")).isTrue();
    }

    /** 21 Dec (tester row 22): Forgot PIN while signed in — a code to the registered number, then new PIN or off. */
    @Test
    void forgotPinWhileSignedIn_codeToOwnNumber_resetsOrTurnsOff() throws Exception {
        Session me = signUp();
        // nothing to recover while it's off
        postJson("/api/v1/auth/two-step/recover/request", me).andExpect(status(400));
        putJson("/api/v1/auth/two-step", me, Map.of("pin", "135790")).andExpect(status(200));
        JsonNode sent = data(postJson("/api/v1/auth/two-step/recover/request", me).andExpect(status(200)).andReturn());
        assertThat(sent.get("maskedNumber").asText()).endsWith(me.phone().substring(me.phone().length() - 4)).contains("•");
        assertThat(sent.get("maskedNumber").asText()).isNotEqualTo(me.phone());
        // wrong code: nothing changes
        postJson("/api/v1/auth/two-step/recover", me, Map.of("code", "000000", "newPin", "424242")).andExpect(status(400));
        // right code (test profile's fixed code) with a new PIN: PIN changed, still on
        postJson("/api/v1/auth/two-step/recover", me, Map.of("code", "123456", "newPin", "424242")).andExpect(status(200));
        assertThat(data(postJson("/api/v1/auth/two-step/check", me, Map.of("pin", "424242")).andReturn()).get("ok").asBoolean()).isTrue();
        assertThat(data(postJson("/api/v1/auth/two-step/check", me, Map.of("pin", "135790")).andReturn()).get("ok").asBoolean()).isFalse();
        // the code can't be used twice
        postJson("/api/v1/auth/two-step/recover", me, Map.of("code", "123456")).andExpect(status(400));
    }

    @Test
    void forgotPinWhileSignedIn_codeWithoutNewPin_turnsItOff() throws Exception {
        Session me = signUp();
        putJson("/api/v1/auth/two-step", me, Map.of("pin", "135790")).andExpect(status(200));
        postJson("/api/v1/auth/two-step/recover/request", me).andExpect(status(200));
        postJson("/api/v1/auth/two-step/recover", me, Map.of("code", "123456")).andExpect(status(200));
        assertThat(otpSignIn(me.phone(), null).hasNonNull("token")).isTrue();
    }

    @Test
    void newAccountsAreNeverAsked() throws Exception {
        String phone = "+9198" + String.format("%08d", (int) (Math.random() * 99_999_999));
        assertThat(otpSignIn(phone, null).hasNonNull("token")).isTrue();
    }
}
