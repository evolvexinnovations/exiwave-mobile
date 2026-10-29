package com.exiwave.it;

import com.exiwave.common.mail.EmailConfig;
import com.exiwave.common.mail.EmailSender;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.test.context.TestPropertySource;

import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

/** Community verification by official work email, end to end (mail captured in memory). */
@TestPropertySource(properties = "exiwave.mail.provider=memory")
class WorkEmailVerificationIT extends AbstractIT {
    @Autowired EmailSender mail;

    private String circle(Session owner, String name, String sector) throws Exception {
        return data(postJson("/api/v1/circles", owner, Map.of("name", name, "kind", "INTEREST", "sector", sector)).andExpect(status(200)).andReturn()).get("id").asText();
    }

    private String lastCode() {
        Matcher m = Pattern.compile("\\b(\\d{6})\\b").matcher(((EmailConfig.MemoryEmailSender) mail).last().body());
        assertThat(m.find()).isTrue();
        return m.group(1);
    }

    @Test
    void officialEmailIsProvenButOnlyAReviewerGivesTheTick() throws Exception {
        Session owner = signUp(), outsider = signUp(), reviewer = signUp();
        String c = circle(owner, "Telangana Updates", "GOVERNMENT");
        String base = "/api/v1/circles/" + c + "/verification/email";

        // Personal mailbox and non-government domain are refused with a clear reason
        String gmail = postJson(base, owner, Map.of("email", "officer@gmail.com", "orgName", "Dept")).andExpect(status(400)).andReturn().getResponse().getContentAsString();
        assertThat(gmail).contains("official work email");
        postJson(base, owner, Map.of("email", "officer@yahoo.co.in", "orgName", "Dept")).andExpect(status(400));
        postJson(base, owner, Map.of("email", "officer@acme.co.in", "orgName", "Dept")).andExpect(status(400));
        // Only managers; outsiders don't learn it exists
        postJson(base, outsider, Map.of("email", "x@telangana.gov.in", "orgName", "Dept")).andExpect(status(404));

        JsonNode sent = data(postJson(base, owner, Map.of("email", "Officer@Telangana.gov.in", "orgName", "IT Department, Telangana")).andExpect(status(200)).andReturn());
        assertThat(sent.get("sentTo").asText()).isEqualTo("o***@telangana.gov.in");
        assertThat(((EmailConfig.MemoryEmailSender) mail).last().to()).isEqualTo("officer@telangana.gov.in");
        String code = lastCode();

        // Wrong code counts; right code proves the mailbox — but grants NO tick
        postJson(base + "/confirm", owner, Map.of("code", code.equals("000000") ? "111111" : "000000")).andExpect(status(400));
        JsonNode v = data(postJson(base + "/confirm", owner, Map.of("code", code)).andExpect(status(200)).andReturn());
        assertThat(v.get("badge").get("active").asBoolean()).isFalse();
        assertThat(v.get("workEmail").get("domain").asText()).isEqualTo("telangana.gov.in");
        assertThat(data(getAs("/api/v1/circles/" + c, owner).andReturn()).get("verification").get("active").asBoolean()).isFalse();
        postJson(base + "/confirm", owner, Map.of("code", code)).andExpect(status(400));   // single-use

        // The documented request (contact = the proven address) goes to review; a reviewer's approval gives the tick
        String r = data(postJson("/api/v1/circles/" + c + "/verification/requests", owner, Map.of("requestedLevel", "ORGANIZATION_IDENTITY",
                "orgName", "IT Department, Telangana", "orgType", "Government department", "relationship", "Officer",
                "contactEmail", "officer@telangana.gov.in", "declaration", true)).andExpect(status(200)).andReturn()).get("id").asText();
        mvc.perform(auth(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put("/api/v1/verification/requests/" + r + "/evidence"), owner)
                .param("fileName", "id-card").param("type", "application/pdf").contentType(MediaType.APPLICATION_OCTET_STREAM)
                .content("%PDF-1.4\n%%EOF".getBytes(java.nio.charset.StandardCharsets.US_ASCII))).andExpect(status(200));
        postJson("/api/v1/verification/requests/" + r + "/submit", owner).andExpect(status(200));
        assertThat(data(getAs("/api/v1/circles/" + c, owner).andReturn()).get("verification").get("active").asBoolean()).isFalse();

        mvc.perform(post("/internal/v1/platform-roles").header("X-Internal-Token", "test-internal-token").contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("userId", reviewer.userId(), "role", "VERIFICATION_REVIEWER", "grant", true)))).andExpect(status(200));
        postJson("/api/v1/admin/verification/requests/" + r + "/approve", reviewer, Map.of("level", "ORGANIZATION_IDENTITY", "reason", "ID card and department letter checked")).andExpect(status(200));
        JsonNode badge = data(getAs("/api/v1/circles/" + c, owner).andReturn()).get("verification");
        assertThat(badge.get("active").asBoolean()).isTrue();
        assertThat(badge.get("sector").asText()).isEqualTo("GOVERNMENT");
    }

    @Test
    void aRequestWithAnUnprovenOrPersonalContactEmailCantBeSubmitted() throws Exception {
        Session owner = signUp();
        String c = circle(owner, "Acme Jobs", "JOBS");
        String r = data(postJson("/api/v1/circles/" + c + "/verification/requests", owner, Map.of("requestedLevel", "COMMUNITY_IDENTITY",
                "orgName", "Acme", "orgType", "Company", "relationship", "HR", "contactEmail", "acme.hr@gmail.com", "declaration", true)).andExpect(status(200)).andReturn()).get("id").asText();
        mvc.perform(auth(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put("/api/v1/verification/requests/" + r + "/evidence"), owner)
                .param("fileName", "reg").param("type", "application/pdf").contentType(MediaType.APPLICATION_OCTET_STREAM)
                .content("%PDF-1.4\n%%EOF".getBytes(java.nio.charset.StandardCharsets.US_ASCII))).andExpect(status(200));
        assertThat(postJson("/api/v1/verification/requests/" + r + "/submit", owner).andExpect(status(400)).andReturn().getResponse().getContentAsString()).contains("official work email");
    }

    @Test
    void educationNeedsAcademicDomain_andTooManyWrongCodesLockTheCode() throws Exception {
        Session owner = signUp();
        String c = circle(owner, "College Club", "EDUCATION");
        String base = "/api/v1/circles/" + c + "/verification/email";
        postJson(base, owner, Map.of("email", "x@coaching.com", "orgName", "Coaching")).andExpect(status(400));
        postJson(base, owner, Map.of("email", "dean@college.ac.in", "orgName", "College")).andExpect(status(200));
        String code = lastCode();
        String wrong = code.equals("000000") ? "111111" : "000000";
        for (int i = 0; i < 5; i++) postJson(base + "/confirm", owner, Map.of("code", wrong)).andExpect(status(400));
        postJson(base + "/confirm", owner, Map.of("code", code)).andExpect(status(400));   // locked after 5 wrong tries
    }

    @Test
    void reviewerRevocationCantBeUndoneByEmail() throws Exception {
        Session owner = signUp(), admin = signUp();
        mvc.perform(post("/internal/v1/platform-roles").header("X-Internal-Token", "test-internal-token").contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("userId", admin.userId(), "role", "VERIFICATION_ADMIN", "grant", true)))).andExpect(status(200));
        String c = circle(owner, "Acme Careers", "JOBS");
        String base = "/api/v1/circles/" + c + "/verification/email";
        postJson(base, owner, Map.of("email", "hr@acme-example.com", "orgName", "Acme")).andExpect(status(200));
        postJson(base + "/confirm", owner, Map.of("code", lastCode())).andExpect(status(200));
        String r = data(postJson("/api/v1/circles/" + c + "/verification/requests", owner, Map.of("requestedLevel", "COMMUNITY_IDENTITY",
                "orgName", "Acme", "orgType", "Company", "relationship", "HR", "contactEmail", "hr@acme-example.com", "declaration", true)).andExpect(status(200)).andReturn()).get("id").asText();
        mvc.perform(auth(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put("/api/v1/verification/requests/" + r + "/evidence"), owner)
                .param("fileName", "reg").param("type", "application/pdf").contentType(MediaType.APPLICATION_OCTET_STREAM)
                .content("%PDF-1.4\n%%EOF".getBytes(java.nio.charset.StandardCharsets.US_ASCII))).andExpect(status(200));
        postJson("/api/v1/verification/requests/" + r + "/submit", owner).andExpect(status(200));
        postJson("/api/v1/admin/verification/requests/" + r + "/approve", admin, Map.of("level", "COMMUNITY_IDENTITY", "reason", "ok")).andExpect(status(200));
        postJson("/api/v1/admin/verification/communities/" + c + "/revoke", admin, Map.of("reason", "Not affiliated")).andExpect(status(200));
        postJson(base, owner, Map.of("email", "hr@acme-example.com", "orgName", "Acme")).andExpect(status(409));
    }
}
