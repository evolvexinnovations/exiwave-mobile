package com.exiwave.it;

import com.exiwave.common.mail.EmailConfig;
import com.exiwave.common.mail.EmailSender;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.test.context.TestPropertySource;

import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

/** 22 Dec: the two-step verification recovery email, end to end (mail captured in memory). */
@TestPropertySource(properties = "exiwave.mail.provider=memory")
class TwoStepRecoveryEmailIT extends AbstractIT {
    @Autowired EmailSender mail;
    @Autowired org.springframework.jdbc.core.JdbcTemplate jdbc;

    private EmailConfig.MemoryEmailSender inbox() { return (EmailConfig.MemoryEmailSender) mail; }

    private String lastCode(String to) {
        assertThat(inbox().last().to()).isEqualTo(to);
        Matcher m = Pattern.compile("\\b(\\d{6})\\b").matcher(inbox().last().body());
        assertThat(m.find()).isTrue();
        return m.group(1);
    }

    /** Resend waits 30 s between codes: let the test move on without sleeping. */
    private void ageCodes() { jdbc.update("update otp_challenge set created_at = created_at - interval '1 minute'"); }

    private JsonNode otpSignIn(String phone) throws Exception {
        String ip = "10.88." + (int) (Math.random() * 250 + 1) + "." + (int) (Math.random() * 250 + 1);
        mvc.perform(post("/api/v1/auth/otp/request").with(r -> { r.setRemoteAddr(ip); return r; })
                .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(Map.of("phoneNumber", phone)))).andExpect(status(200));
        Map<String, Object> body = new HashMap<>(Map.of("phoneNumber", phone, "code", "123456", "device", Map.of("name", "New phone", "platform", "ANDROID", "appVersion", "1.0.0")));
        return data(mvc.perform(post("/api/v1/auth/otp/verify").with(r -> { r.setRemoteAddr(ip); return r; })
                .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body))).andExpect(status(200)).andReturn());
    }

    private org.springframework.test.web.servlet.ResultActions anon(String path, Object body) throws Exception {
        return mvc.perform(post(path).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body)));
    }

    @Test
    void addChangeAndRemoveTheRecoveryEmail() throws Exception {
        Session me = signUp();
        // needs two-step on first
        postJson("/api/v1/auth/two-step/email/request", me, Map.of("email", "me@example.com")).andExpect(status(400));
        putJson("/api/v1/auth/two-step", me, Map.of("pin", "135790")).andExpect(status(200));
        JsonNode empty = data(getAs("/api/v1/auth/two-step/email", me).andReturn());
        assertThat(empty.path("email").isMissingNode()).isTrue();
        assertThat(empty.get("available").asBoolean()).isTrue();

        postJson("/api/v1/auth/two-step/email/request", me, Map.of("email", "not an email")).andExpect(status(400));
        JsonNode sent = data(postJson("/api/v1/auth/two-step/email/request", me, Map.of("email", "  Balu.K@Example.com ")).andExpect(status(200)).andReturn());
        assertThat(sent.get("maskedEmail").asText()).isEqualTo("ba•••@example.com");
        String code = lastCode("balu.k@example.com");
        // pending until the code is typed
        JsonNode pending = data(getAs("/api/v1/auth/two-step/email", me).andReturn());
        assertThat(pending.path("email").isMissingNode()).isTrue();
        assertThat(pending.get("pendingEmail").asText()).isEqualTo("balu.k@example.com");
        // resend too soon is refused
        postJson("/api/v1/auth/two-step/email/request", me, Map.of("email", "balu.k@example.com")).andExpect(status(429));

        postJson("/api/v1/auth/two-step/email/verify", me, Map.of("code", code.equals("000000") ? "111111" : "000000")).andExpect(status(400));
        JsonNode ok = data(postJson("/api/v1/auth/two-step/email/verify", me, Map.of("code", code)).andExpect(status(200)).andReturn());
        assertThat(ok.get("email").asText()).isEqualTo("balu.k@example.com");
        // a used code can't be replayed
        postJson("/api/v1/auth/two-step/email/verify", me, Map.of("code", code)).andExpect(status(400));

        // change: the old one stays until the new one is confirmed
        ageCodes();
        postJson("/api/v1/auth/two-step/email/request", me, Map.of("email", "new@example.org")).andExpect(status(200));
        String c2 = lastCode("new@example.org");
        assertThat(data(getAs("/api/v1/auth/two-step/email", me).andReturn()).get("email").asText()).isEqualTo("balu.k@example.com");
        postJson("/api/v1/auth/two-step/email/verify", me, Map.of("code", c2)).andExpect(status(200));
        assertThat(data(getAs("/api/v1/auth/two-step/email", me).andReturn()).get("email").asText()).isEqualTo("new@example.org");

        deleteAs("/api/v1/auth/two-step/email", me).andExpect(status(200));
        assertThat(data(getAs("/api/v1/auth/two-step/email", me).andReturn()).path("email").isMissingNode()).isTrue();
    }

    @Test
    void forgotPinWhileSignedIn_codeByEmail_turnsItOffOrSetsANewPin() throws Exception {
        Session me = signUp();
        putJson("/api/v1/auth/two-step", me, Map.of("pin", "135790")).andExpect(status(200));
        // no recovery email yet
        postJson("/api/v1/auth/two-step/recover/email/request", me).andExpect(status(400));
        postJson("/api/v1/auth/two-step/email/request", me, Map.of("email", "me@example.com")).andExpect(status(200));
        postJson("/api/v1/auth/two-step/email/verify", me, Map.of("code", lastCode("me@example.com"))).andExpect(status(200));

        ageCodes();
        JsonNode sent = data(postJson("/api/v1/auth/two-step/recover/email/request", me).andExpect(status(200)).andReturn());
        assertThat(sent.get("maskedEmail").asText()).isEqualTo("m•••@example.com");
        assertThat(sent.get("delivered").asBoolean()).isTrue();
        // the same endpoint as the SMS code finishes it: here, a new PIN
        postJson("/api/v1/auth/two-step/recover", me, Map.of("code", lastCode("me@example.com"), "newPin", "246802")).andExpect(status(200));
        assertThat(data(postJson("/api/v1/auth/two-step/check", me, Map.of("pin", "246802")).andReturn()).get("ok").asBoolean()).isTrue();
    }

    @Test
    void forgotPinOnANewPhone_emailedCodeSignsInAtOnce_andTurnsTwoStepOff() throws Exception {
        Session me = signUp();
        putJson("/api/v1/auth/two-step", me, Map.of("pin", "135790")).andExpect(status(200));
        postJson("/api/v1/auth/two-step/email/request", me, Map.of("email", "me@example.com")).andExpect(status(200));
        postJson("/api/v1/auth/two-step/email/verify", me, Map.of("code", lastCode("me@example.com"))).andExpect(status(200));

        String challenge = otpSignIn(me.phone()).get("twoStep").get("challengeId").asText();
        anon("/api/v1/auth/two-step/forgot/email", Map.of("challengeId", UUID.randomUUID().toString())).andExpect(status(400));
        ageCodes();
        JsonNode sent = data(anon("/api/v1/auth/two-step/forgot/email", Map.of("challengeId", challenge)).andExpect(status(200)).andReturn());
        assertThat(sent.get("maskedEmail").asText()).isEqualTo("m•••@example.com");
        String code = lastCode("me@example.com");
        anon("/api/v1/auth/two-step/forgot/email/verify", Map.of("challengeId", challenge, "code", code.equals("000000") ? "111111" : "000000")).andExpect(status(400));
        JsonNode in = data(anon("/api/v1/auth/two-step/forgot/email/verify", Map.of("challengeId", challenge, "code", code)).andExpect(status(200)).andReturn());
        assertThat(in.get("token").asText()).isNotBlank();
        assertThat(in.get("userId").asText()).isEqualTo(me.userId().toString());
        // a code for one challenge can't be replayed
        anon("/api/v1/auth/two-step/forgot/email/verify", Map.of("challengeId", challenge, "code", code)).andExpect(status(400));
        // two-step is off now, so the next new phone signs straight in
        assertThat(otpSignIn(me.phone()).hasNonNull("token")).isTrue();
    }

    @Test
    void signedOutEmailRoutesNeedAValidChallenge_andNoEmailMeansNoCode() throws Exception {
        Session me = signUp();
        putJson("/api/v1/auth/two-step", me, Map.of("pin", "135790")).andExpect(status(200));
        String challenge = otpSignIn(me.phone()).get("twoStep").get("challengeId").asText();
        anon("/api/v1/auth/two-step/forgot/email", Map.of("challengeId", challenge)).andExpect(status(400)); // no recovery email
        anon("/api/v1/auth/two-step/forgot/email", Map.of()).andExpect(status(400));
        anon("/api/v1/auth/two-step/forgot/email/verify", Map.of("challengeId", challenge, "code", "123456")).andExpect(status(400));
    }
}
