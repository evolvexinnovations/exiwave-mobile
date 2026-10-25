package com.exiwave.it;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;

import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

class AuthFlowIT extends AbstractIT {

    @Test
    void otpSignInCreatesAccountAndDevice_thenRefreshRotatesAndDetectsReuse() throws Exception {
        Session s = signUp();
        JsonNode me = data(getAs("/api/v1/users/me", s).andExpect(status(200)).andReturn());
        assertThat(me.get("id").asText()).isEqualTo(s.userId().toString());
        assertThat(me.get("state").asText()).isEqualTo("ACTIVE");
        assertThat(me.has("phone")).isFalse(); // the raw number is never stored or returned

        // refresh → new pair; old refresh token is now single-use
        JsonNode r1 = data(mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post("/api/v1/auth/refresh").header("X-Refresh-Token", s.refreshToken())).andExpect(status(200)).andReturn());
        String refresh2 = r1.get("refreshToken").asText();
        assertThat(refresh2).isNotEqualTo(s.refreshToken());
        // within the retry grace window a replay of the previous token continues from the unused replacement
        JsonNode r2 = data(mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post("/api/v1/auth/refresh").header("X-Refresh-Token", s.refreshToken())).andExpect(status(200)).andReturn());
        String refresh3 = r2.get("refreshToken").asText();
        assertThat(refresh3).isNotEqualTo(refresh2);
        // refresh2 was consumed by that rotation; presenting it again (its replacement refresh3 is unused) also continues…
        // …but presenting a token whose replacement has already been used is theft: the whole family dies.
        JsonNode r3 = data(mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post("/api/v1/auth/refresh").header("X-Refresh-Token", refresh3)).andExpect(status(200)).andReturn());
        String refresh4 = r3.get("refreshToken").asText();
        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post("/api/v1/auth/refresh").header("X-Refresh-Token", refresh4)).andExpect(status(200)); // refresh4 used → replacement used
        JsonNode denied = body(mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post("/api/v1/auth/refresh").header("X-Refresh-Token", refresh3)).andExpect(status(401)).andReturn());
        assertThat(denied.get("errorCode").asText()).isEqualTo("SESSION_REVOKED");
        // every session in the family is revoked, including the latest access token
        getAs("/api/v1/users/me", new Session(s.userId(), s.deviceId(), r3.get("token").asText(), null, s.phone())).andExpect(status(401));
    }

    @Test
    void wrongCodeIsRejectedWithoutRevealingAccountExistence() throws Exception {
        String phone = "+91987650" + String.format("%04d", (int) (Math.random() * 10000));
        String ip = "10.250." + (int) (Math.random() * 250) + "." + (int) (Math.random() * 250 + 1);
        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post("/api/v1/auth/otp/request").with(r -> { r.setRemoteAddr(ip); return r; })
                .contentType("application/json").content(json.writeValueAsString(Map.of("phoneNumber", phone)))).andExpect(status(200));
        JsonNode err = body(mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post("/api/v1/auth/otp/verify").with(r -> { r.setRemoteAddr(ip); return r; })
                .contentType("application/json").content(json.writeValueAsString(Map.of("phoneNumber", phone, "code", "000000",
                "device", Map.of("platform", "ANDROID"))))).andExpect(status(400)).andReturn());
        assertThat(err.get("errorCode").asText()).isEqualTo("VALIDATION_FAILED");
        assertThat(err.get("message").asText()).doesNotContainIgnoringCase("exist");
    }

    @Test
    void logoutRevokesSession_andRevokedDeviceCannotAct() throws Exception {
        Session s = signUp();
        Session second = signIn(s.phone(), null, "WEB");    // second device (linked web), same account — a 2nd phone would replace the 1st
        assertThat(second.userId()).isEqualTo(s.userId());
        assertThat(second.deviceId()).isNotEqualTo(s.deviceId());
        JsonNode devices = data(getAs("/api/v1/devices", s).andExpect(status(200)).andReturn());
        assertThat(devices).hasSize(2);

        // first device revokes the second → its token stops working immediately
        deleteAs("/api/v1/devices/" + second.deviceId(), s).andExpect(status(200));
        JsonNode err = body(getAs("/api/v1/users/me", second).andExpect(status(401)).andReturn());
        assertThat(err.get("errorCode").asText()).isEqualTo("SESSION_REVOKED");

        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post("/api/v1/auth/logout").header("X-Refresh-Token", s.refreshToken())).andExpect(status(200));
        getAs("/api/v1/users/me", s).andExpect(status(401));
        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post("/api/v1/auth/refresh").header("X-Refresh-Token", s.refreshToken())).andExpect(status(401));
    }

    @Test
    void cannotRevokeAnotherUsersDevice() throws Exception {
        Session a = signUp();
        Session b = signUp();
        deleteAs("/api/v1/devices/" + b.deviceId(), a).andExpect(status(404));
        getAs("/api/v1/users/me", b).andExpect(status(200));
    }

    @Test
    void internalEndpointsRequireTheInternalToken() throws Exception {
        Session a = signUp();
        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post("/internal/v1/users/" + UUID.randomUUID() + "/suspend").contentType("application/json").content("{\"suspended\":true,\"reason\":\"x\"}"))
                .andExpect(status(401));
        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post("/internal/v1/users/" + a.userId() + "/suspend").header("Authorization", "Bearer " + a.token())
                .contentType("application/json").content("{\"suspended\":true,\"reason\":\"x\"}")).andExpect(status(403));
        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post("/internal/v1/users/" + a.userId() + "/suspend").header("X-Internal-Token", "test-internal-token")
                .contentType("application/json").content("{\"suspended\":true,\"reason\":\"abuse review\"}")).andExpect(status(200));
        JsonNode err = body(getAs("/api/v1/users/me", a).andExpect(status(401)).andReturn());
        assertThat(err.get("errorCode").asText()).isEqualTo("SESSION_REVOKED");
    }

    @Test
    void unauthenticatedAndMalformedRequestsGetTheErrorEnvelope() throws Exception {
        JsonNode e = body(getAs("/api/v1/users/me", null).andExpect(status(401)).andReturn());
        assertThat(e.get("success").asBoolean()).isFalse();
        assertThat(e.get("errorCode").asText()).isEqualTo("UNAUTHENTICATED");
        assertThat(e.get("reference").asText()).isNotBlank();
        JsonNode v = body(postJson("/api/v1/auth/otp/request", null, Map.of("phoneNumber", "not-a-number")).andExpect(status(400)).andReturn());
        assertThat(v.get("errorCode").asText()).isEqualTo("BAD_REQUEST");
    }
}
