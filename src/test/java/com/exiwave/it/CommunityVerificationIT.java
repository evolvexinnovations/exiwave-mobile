package com.exiwave.it;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

/**
 * Community sectors + verification, end to end on real PostgreSQL/Redis: who may request, who may decide,
 * what each state shows, evidence privacy, sector changes, search filters and history.
 */
@org.springframework.test.context.TestPropertySource(properties = "exiwave.mail.provider=memory")
class CommunityVerificationIT extends AbstractIT {
    @org.springframework.beans.factory.annotation.Autowired com.exiwave.common.mail.EmailSender mail;
    private static final byte[] PDF = ("%PDF-1.4\n% test document\n1 0 obj << >> endobj\n%%EOF").getBytes(StandardCharsets.US_ASCII);
    private static final byte[] NOT_A_PDF = "hello, I am plain text pretending".getBytes(StandardCharsets.US_ASCII);

    private String circle(Session owner, String name, String sector, Session... members) throws Exception {
        Map<String, Object> body = new java.util.HashMap<>(Map.of("name", name, "kind", "INTEREST"));
        if (sector != null) body.put("sector", sector);
        String id = data(postJson("/api/v1/circles", owner, body).andExpect(status(200)).andReturn()).get("id").asText();
        if (members.length > 0) {
            // Invitees are added straight away (WhatsApp-style), no accept step.
            JsonNode inv = data(postJson("/api/v1/circles/" + id + "/invites", owner, Map.of("userIds", java.util.Arrays.stream(members).map(Session::userId).toList())).andExpect(status(200)).andReturn());
            assertThat(inv.get("sent").asInt()).isEqualTo(members.length);
        }
        return id;
    }

    private void grant(Session who, String role) throws Exception {
        mvc.perform(post("/internal/v1/platform-roles").header("X-Internal-Token", "test-internal-token").contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("userId", who.userId(), "role", role, "grant", true)))).andExpect(status(200));
    }

    private org.springframework.test.web.servlet.ResultActions upload(Session as, String requestId, String type, byte[] bytes) throws Exception {
        return mvc.perform(auth(put("/api/v1/verification/requests/" + requestId + "/evidence"), as)
                .param("fileName", "proof").param("type", type).contentType(MediaType.APPLICATION_OCTET_STREAM).content(bytes));
    }

    /** An official address that fits each sector (government/education need their own domains). */
    private static String officialEmail(String sector) {
        return switch (sector) { case "EDUCATION" -> "registrar@example.ac.in"; case "GOVERNMENT" -> "info@example.gov.in"; default -> "hr@example-org.com"; };
    }

    private String sectorOf(Session owner, String circleId) throws Exception {
        return data(getAs("/api/v1/circles/" + circleId, owner).andExpect(status(200)).andReturn()).get("sector").asText();
    }

    /** Prove the official work email with the mailed 6-digit code (required before any request can be submitted). */
    private void proveEmail(Session owner, String circleId) throws Exception {
        String email = officialEmail(sectorOf(owner, circleId));
        postJson("/api/v1/circles/" + circleId + "/verification/email", owner, Map.of("email", email, "orgName", "Example Org")).andExpect(status(200));
        java.util.regex.Matcher m = java.util.regex.Pattern.compile("\\b(\\d{6})\\b").matcher(((com.exiwave.common.mail.EmailConfig.MemoryEmailSender) mail).last().body());
        assertThat(m.find()).isTrue();
        postJson("/api/v1/circles/" + circleId + "/verification/email/confirm", owner, Map.of("code", m.group(1))).andExpect(status(200));
    }

    private String start(Session owner, String circleId, String level) throws Exception {
        String id = data(postJson("/api/v1/circles/" + circleId + "/verification/requests", owner, Map.of(
                "requestedLevel", level, "orgName", "Greater Example Municipal Corporation", "orgType", "Municipal body",
                "relationship", "Communications officer", "contactEmail", officialEmail(sectorOf(owner, circleId)), "declaration", true))
                .andExpect(status(200)).andReturn()).get("id").asText();
        return id;
    }

    private JsonNode badge(Session as, String circleId) throws Exception {
        return data(getAs("/api/v1/circles/" + circleId, as).andExpect(status(200)).andReturn()).get("verification");
    }

    @Test
    void fullLifecycle_withSecurityRules() throws Exception {
        Session owner = signUp(), mod = signUp(), member = signUp(), outsider = signUp(), reviewer = signUp(), admin = signUp();
        String c = circle(owner, "City Updates", "GOVERNMENT", mod, member);
        putJson("/api/v1/circles/" + c + "/members/" + mod.userId() + "/role?role=MODERATOR", owner, Map.of()).andExpect(status(200));

        // Choosing a sector grants nothing
        JsonNode b0 = badge(member, c);
        assertThat(b0.get("sector").asText()).isEqualTo("GOVERNMENT");
        assertThat(b0.get("status").asText()).isEqualTo("UNVERIFIED");
        assertThat(b0.get("active").asBoolean()).isFalse();

        // A client can't smuggle a status in: extra fields are ignored or refused, never applied
        int smuggled = postJson("/api/v1/circles", owner, Map.of("name", "Sneaky", "kind", "OTHER", "sector", "BUSINESS",
                "verificationStatus", "VERIFIED", "verificationLevel", "OFFICIAL_AUTHORIZATION")).andReturn().getResponse().getStatus();
        if (smuggled == 200) {
            String sneaky = data(getAs("/api/v1/circles/search?q=Sneaky", owner).andReturn()).get("items").get(0).get("id").asText();
            assertThat(badge(owner, sneaky).get("active").asBoolean()).isFalse();
        } else assertThat(smuggled).isEqualTo(400);

        // Only managers can request; outsiders don't even learn the community exists
        postJson("/api/v1/circles/" + c + "/verification/requests", member, Map.of("requestedLevel", "COMMUNITY_IDENTITY", "orgName", "x", "orgType", "x", "relationship", "x", "declaration", true)).andExpect(status(403));
        postJson("/api/v1/circles/" + c + "/verification/requests", outsider, Map.of("requestedLevel", "COMMUNITY_IDENTITY", "orgName", "x", "orgType", "x", "relationship", "x", "declaration", true)).andExpect(status(404));
        // The declaration is mandatory
        postJson("/api/v1/circles/" + c + "/verification/requests", owner, Map.of("requestedLevel", "COMMUNITY_IDENTITY", "orgName", "x", "orgType", "x", "relationship", "x", "declaration", false)).andExpect(status(400));

        String r = start(owner, c, "ORGANIZATION_IDENTITY");
        // one open request per community
        postJson("/api/v1/circles/" + c + "/verification/requests", mod, Map.of("requestedLevel", "COMMUNITY_IDENTITY", "orgName", "x", "orgType", "x", "relationship", "x", "declaration", true)).andExpect(status(409));
        // evidence rules: required for this level, real file types only
        postJson("/api/v1/verification/requests/" + r + "/submit", owner).andExpect(status(400));
        upload(owner, r, "application/pdf", NOT_A_PDF).andExpect(status(415));
        upload(owner, r, "text/html", PDF).andExpect(status(415));
        upload(member, r, "application/pdf", PDF).andExpect(status(403));
        JsonNode withDoc = data(upload(owner, r, "application/pdf", PDF).andExpect(status(200)).andReturn());
        String evidenceId = withDoc.get("evidence").get(0).get("id").asText();
        // Documents alone aren't enough: the official work email must be proven by code first
        String noProof = postJson("/api/v1/verification/requests/" + r + "/submit", owner).andExpect(status(400)).andReturn().getResponse().getContentAsString();
        assertThat(noProof).contains("work email");
        proveEmail(owner, c);
        assertThat(data(postJson("/api/v1/verification/requests/" + r + "/submit", owner).andExpect(status(200)).andReturn()).get("status").asText()).isEqualTo("PENDING");
        JsonNode pending = badge(member, c);
        assertThat(pending.get("status").asText()).isEqualTo("PENDING");
        assertThat(pending.get("active").asBoolean()).isFalse();

        // Evidence is private: not members, not outsiders
        getAs("/api/v1/verification/requests/" + r + "/evidence/" + evidenceId, member).andExpect(status(404));
        getAs("/api/v1/verification/requests/" + r + "/evidence/" + evidenceId, outsider).andExpect(status(404));
        assertThat(getAs("/api/v1/verification/requests/" + r + "/evidence/" + evidenceId, owner).andExpect(status(200)).andReturn().getResponse().getContentAsByteArray()).isEqualTo(PDF);
        // The public badge view never carries documents or applicant details
        assertThat(badge(member, c).toString()).doesNotContain("info@example.gov.in").doesNotContain(evidenceId);

        // Owners can't verify themselves; the review API needs a platform role
        postJson("/api/v1/admin/verification/requests/" + r + "/approve", owner, Map.of("level", "ORGANIZATION_IDENTITY", "reason", "ok")).andExpect(status(403));
        getAs("/api/v1/admin/verification/summary", mod).andExpect(status(403));
        // Roles come only from operators (internal token)
        int noToken = mvc.perform(post("/internal/v1/platform-roles").contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("userId", owner.userId(), "role", "VERIFICATION_ADMIN", "grant", true)))).andReturn().getResponse().getStatus();
        assertThat(noToken).isIn(401, 403);
        int userToken = mvc.perform(auth(post("/internal/v1/platform-roles"), owner).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("userId", owner.userId(), "role", "VERIFICATION_ADMIN", "grant", true)))).andReturn().getResponse().getStatus();
        assertThat(userToken).isIn(401, 403);
        grant(reviewer, "VERIFICATION_REVIEWER");
        grant(admin, "VERIFICATION_ADMIN");
        assertThat(data(getAs("/api/v1/verification/roles", reviewer).andReturn()).get("reviewer").asBoolean()).isTrue();
        assertThat(data(getAs("/api/v1/verification/roles", owner).andReturn()).get("reviewer").asBoolean()).isFalse();

        // Reviewer sees the queue and the documents
        JsonNode q = data(getAs("/api/v1/admin/verification/requests?status=PENDING&sector=GOVERNMENT", reviewer).andExpect(status(200)).andReturn());
        assertThat(q.get("items").toString()).contains(r);
        getAs("/api/v1/verification/requests/" + r + "/evidence/" + evidenceId, reviewer).andExpect(status(200));
        // …and that the contact email was proven to be an official mailbox
        JsonNode detail = data(getAs("/api/v1/admin/verification/requests/" + r, reviewer).andExpect(status(200)).andReturn());
        assertThat(detail.get("workEmailVerified").asBoolean()).isTrue();
        assertThat(detail.get("contactEmail").asText()).isEqualTo("info@example.gov.in");
        // Never more than was requested
        postJson("/api/v1/admin/verification/requests/" + r + "/approve", reviewer, Map.of("level", "OFFICIAL_AUTHORIZATION", "reason", "x")).andExpect(status(403));
        JsonNode approved = data(postJson("/api/v1/admin/verification/requests/" + r + "/approve", reviewer,
                Map.of("level", "ORGANIZATION_IDENTITY", "reason", "Documents match the municipal register")).andExpect(status(200)).andReturn());
        assertThat(approved.get("status").asText()).isEqualTo("APPROVED");
        JsonNode v = badge(member, c);
        assertThat(v.get("active").asBoolean()).isTrue();
        assertThat(v.get("level").asText()).isEqualTo("ORGANIZATION_IDENTITY");
        assertThat(v.get("label").asText()).isEqualTo("Identity Verified");
        assertThat(v.get("orgName").asText()).isEqualTo("Greater Example Municipal Corporation");
        assertThat(v.get("explanation").asText()).contains("not a government endorsement");
        // approving twice is refused
        postJson("/api/v1/admin/verification/requests/" + r + "/approve", reviewer, Map.of("level", "ORGANIZATION_IDENTITY", "reason", "again")).andExpect(status(409));

        // Search filters
        assertThat(data(getAs("/api/v1/circles/search?verified=verified", member).andReturn()).get("items").toString()).contains(c);
        assertThat(data(getAs("/api/v1/circles/search?verified=unverified", member).andReturn()).get("items").toString()).doesNotContain(c);
        assertThat(data(getAs("/api/v1/circles/search?sector=JOBS", member).andReturn()).get("items").toString()).doesNotContain(c);
        assertThat(data(getAs("/api/v1/circles/search?sector=GOVERNMENT&q=city", member).andReturn()).get("items").toString()).contains(c);
        assertThat(data(getAs("/api/v1/circles/search?sector=GOVERNMENT", outsider).andReturn()).get("items").toString()).doesNotContain(c); // private communities stay private
        getAs("/api/v1/circles/search?sector=NASA", member).andExpect(status(400));

        // A sector change never carries verification over silently: badge off until a reviewer reconfirms
        patchJson("/api/v1/circles/" + c, member, Map.of("sector", "JOBS")).andExpect(status(403));
        patchJson("/api/v1/circles/" + c, owner, Map.of("sector", "JOBS")).andExpect(status(200));
        JsonNode moved = badge(member, c);
        assertThat(moved.get("active").asBoolean()).isFalse();
        assertThat(moved.get("reviewNeeded").asBoolean()).isTrue();
        postJson("/api/v1/admin/verification/communities/" + c + "/reconfirm", reviewer, Map.of("reason", "Same employer, new focus")).andExpect(status(200));
        assertThat(badge(member, c).get("label").asText()).isEqualTo("Organization Verified");

        // Suspend (reviewer) → reinstate (admin only) → revoke (admin only)
        postJson("/api/v1/admin/verification/communities/" + c + "/suspend", reviewer, Map.of("reason", "Reported impersonation")).andExpect(status(200));
        JsonNode susp = badge(member, c);
        assertThat(susp.get("status").asText()).isEqualTo("SUSPENDED");
        assertThat(susp.get("active").asBoolean()).isFalse();
        assertThat(susp.path("orgName").isNull() || susp.path("orgName").isMissingNode()).isTrue();
        assertThat(data(getAs("/api/v1/circles/search?verified=verified", member).andReturn()).get("items").toString()).doesNotContain(c);
        postJson("/api/v1/admin/verification/communities/" + c + "/reinstate", reviewer, Map.of("reason", "x")).andExpect(status(403));
        postJson("/api/v1/admin/verification/communities/" + c + "/reinstate", admin, Map.of("reason", "Report was false")).andExpect(status(200));
        assertThat(badge(member, c).get("active").asBoolean()).isTrue();
        postJson("/api/v1/admin/verification/communities/" + c + "/revoke", reviewer, Map.of("reason", "x")).andExpect(status(403));
        postJson("/api/v1/admin/verification/communities/" + c + "/revoke", admin, Map.of("reason", "Organization closed")).andExpect(status(200));
        JsonNode revoked = badge(member, c);
        assertThat(revoked.get("status").asText()).isEqualTo("REVOKED");
        assertThat(revoked.get("active").asBoolean()).isFalse();
        assertThat(revoked.path("level").isNull() || revoked.path("level").isMissingNode()).isTrue();

        // Auditable history, newest first
        JsonNode hist = data(getAs("/api/v1/admin/verification/communities/" + c + "/history", reviewer).andExpect(status(200)).andReturn());
        List<String> actions = new java.util.ArrayList<>();
        hist.forEach(h -> actions.add(h.get("action").asText()));
        assertThat(actions).containsSubsequence("REVOKED", "REINSTATED", "SUSPENDED", "SECTOR_RECONFIRMED", "SECTOR_CHANGED_REVIEW", "APPROVED", "SUBMITTED", "REQUEST_CREATED");
        getAs("/api/v1/admin/verification/communities/" + c + "/history", owner).andExpect(status(403));
    }

    @Test
    void officialAuthorization_needsAdmin_rightSector_andMoreEvidence() throws Exception {
        Session owner = signUp(), reviewer = signUp(), admin = signUp();
        grant(reviewer, "VERIFICATION_REVIEWER");
        grant(admin, "VERIFICATION_ADMIN");
        String jobs = circle(owner, "Hiring Hub", "JOBS");
        postJson("/api/v1/circles/" + jobs + "/verification/requests", owner, Map.of("requestedLevel", "OFFICIAL_AUTHORIZATION", "orgName", "x", "orgType", "x", "relationship", "x", "declaration", true)).andExpect(status(400));

        String edu = circle(owner, "State University", "EDUCATION");
        String r = start(owner, edu, "OFFICIAL_AUTHORIZATION");
        proveEmail(owner, edu);
        upload(owner, r, "application/pdf", PDF).andExpect(status(200));
        postJson("/api/v1/verification/requests/" + r + "/submit", owner).andExpect(status(400)); // needs 2 documents
        upload(owner, r, "image/png", new byte[]{(byte) 0x89, 'P', 'N', 'G', 13, 10, 26, 10, 0, 0}).andExpect(status(200));
        postJson("/api/v1/verification/requests/" + r + "/submit", owner).andExpect(status(200));
        postJson("/api/v1/admin/verification/requests/" + r + "/approve", reviewer, Map.of("level", "OFFICIAL_AUTHORIZATION", "reason", "x")).andExpect(status(403));
        postJson("/api/v1/admin/verification/requests/" + r + "/approve", admin, Map.of("level", "OFFICIAL_AUTHORIZATION", "reason", "Registrar letter verified")).andExpect(status(200));
        JsonNode b = badge(owner, edu);
        assertThat(b.get("label").asText()).isEqualTo("Official Institution");
        // Moving an officially authorized community to a sector where that can't exist can't be reconfirmed
        patchJson("/api/v1/circles/" + edu, owner, Map.of("sector", "BUSINESS")).andExpect(status(200));
        postJson("/api/v1/admin/verification/communities/" + edu + "/reconfirm", admin, Map.of("reason", "x")).andExpect(status(409));
        assertThat(badge(owner, edu).get("active").asBoolean()).isFalse();
    }

    @Test
    void rejection_infoRequests_resubmission_conflicts_andSummary() throws Exception {
        Session owner = signUp(), reviewer = signUp(), friend = signUp();
        grant(reviewer, "VERIFICATION_REVIEWER");
        String c = circle(owner, "Founders", "BUSINESS");
        String r = start(owner, c, "COMMUNITY_IDENTITY");
        proveEmail(owner, c);
        upload(owner, r, "application/pdf", PDF).andExpect(status(200));
        postJson("/api/v1/verification/requests/" + r + "/submit", owner).andExpect(status(200));
        // ask for more → applicant answers (and may add a document) → back to pending
        postJson("/api/v1/admin/verification/requests/" + r + "/request-info", reviewer, Map.of("message", "Please add your company registration.")).andExpect(status(200));
        JsonNode mine = data(getAs("/api/v1/circles/" + c + "/verification", owner).andReturn());
        assertThat(mine.get("latestRequest").get("status").asText()).isEqualTo("NEEDS_INFO");
        assertThat(mine.get("latestRequest").get("infoRequest").asText()).contains("registration");
        assertThat(mine.get("latestRequest").has("reviewerNotes")).isFalse();
        upload(owner, r, "application/pdf", PDF).andExpect(status(200));
        postJson("/api/v1/verification/requests/" + r + "/respond", owner, Map.of("message", "Attached.")).andExpect(status(200));
        // reject: never shows as verified, and a new request must wait for the cooldown
        postJson("/api/v1/admin/verification/requests/" + r + "/reject", reviewer, Map.of("reason", "Registration name doesn't match")).andExpect(status(200));
        JsonNode b = badge(owner, c);
        assertThat(b.get("status").asText()).isEqualTo("REJECTED");
        assertThat(b.get("active").asBoolean()).isFalse();
        JsonNode after = data(getAs("/api/v1/circles/" + c + "/verification", owner).andReturn());
        assertThat(after.get("canRequest").asBoolean()).isFalse();
        assertThat(after.get("latestRequest").get("decisionReason").asText()).contains("doesn't match");
        postJson("/api/v1/circles/" + c + "/verification/requests", owner, Map.of("requestedLevel", "COMMUNITY_IDENTITY", "orgName", "x", "orgType", "x", "relationship", "x", "declaration", true)).andExpect(status(400));

        // conflict of interest: a reviewer can't decide on a community they're in
        String own = circle(owner, "Reviewer's own", "JOBS", reviewer);
        String r2 = start(owner, own, "COMMUNITY_IDENTITY");
        proveEmail(owner, own);
        upload(owner, r2, "application/pdf", PDF).andExpect(status(200));
        postJson("/api/v1/verification/requests/" + r2 + "/submit", owner).andExpect(status(200));
        postJson("/api/v1/admin/verification/requests/" + r2 + "/approve", reviewer, Map.of("level", "COMMUNITY_IDENTITY", "reason", "x")).andExpect(status(403));
        // withdraw closes it and the badge returns to unverified
        postJson("/api/v1/verification/requests/" + r2 + "/withdraw", owner).andExpect(status(200));
        assertThat(badge(owner, own).get("status").asText()).isEqualTo("UNVERIFIED");
        // a user can't act on someone else's request
        postJson("/api/v1/verification/requests/" + r2 + "/withdraw", friend).andExpect(status(404));

        JsonNode s = data(getAs("/api/v1/admin/verification/summary", reviewer).andExpect(status(200)).andReturn());
        assertThat(s.get("totalCommunities").asLong()).isGreaterThanOrEqualTo(2);
        assertThat(s.get("rejectedRequests").asLong()).isGreaterThanOrEqualTo(1);
        assertThat(s.get("bySector").get("BUSINESS").asLong()).isGreaterThanOrEqualTo(1);
        assertThat(UUID.fromString(c)).isNotNull();
    }
}
