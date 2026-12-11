package com.exiwave.it;

import com.exiwave.connect.domain.ConnectEnums.PlatformRole;
import com.exiwave.connect.domain.ConnectRepositories;
import com.exiwave.connect.domain.PlatformAdmin;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** 11 Dec: the blue verified badge - who can grant/revoke it, and what the apps see. */
class AccountVerificationIT extends AbstractIT {
    private static final String OFFICIAL = "00000000-0000-0000-0000-00000000ff1c";
    @Autowired JdbcTemplate jdbc;
    @Autowired ConnectRepositories.PlatformAdmins platformAdmins;

    private List<String> verifiedIds(Session as) throws Exception {
        JsonNode d = data(getAs("/api/v1/verified-accounts", as).andExpect(status(200)).andReturn());
        List<String> ids = new ArrayList<>();
        d.get("ids").forEach(n -> ids.add(n.asText()));
        return ids;
    }

    private Session superAdmin() throws Exception {
        Session s = signUp();
        platformAdmins.save(new PlatformAdmin(s.userId(), PlatformRole.SUPER_ADMIN, null, Instant.now()));
        return s;
    }

    @Test
    void officialAccountIsVerifiedFromTheStart_unverifiedUserIsNot() throws Exception {
        Session user = signUp();
        List<String> ids = verifiedIds(user);
        assertThat(ids).contains(OFFICIAL);
        assertThat(ids).doesNotContain(user.userId().toString());
    }

    @Test
    void superAdminVerifies_badgeShows_persistsAcrossSignIn_revokeRemovesIt_historyAndAuditKept() throws Exception {
        Session admin = superAdmin();
        Session asha = signUp();
        Session viewer = signUp();

        postJson("/api/v1/admin/app/verification/accounts/" + asha.userId() + "/verify", admin,
                Map.of("verificationType", "INDIVIDUAL", "reason", "Public figure, identity checked")).andExpect(status(200));
        assertThat(verifiedIds(viewer)).contains(asha.userId().toString());

        // verifying again is refused, never a second record
        postJson("/api/v1/admin/app/verification/accounts/" + asha.userId() + "/verify", admin,
                Map.of("verificationType", "INDIVIDUAL", "reason", "Public figure, identity checked")).andExpect(status(409));
        assertThat(jdbc.queryForObject("select count(*) from account_verification where user_id = ?", Integer.class, asha.userId())).isEqualTo(1);

        // still verified after signing in again (it's server data, not session or device state)
        Session again = signIn(asha.phone(), asha.deviceId());
        assertThat(verifiedIds(again)).contains(asha.userId().toString());

        postJson("/api/v1/admin/app/verification/accounts/" + asha.userId() + "/revoke", admin,
                Map.of("reason", "Verification no longer applies")).andExpect(status(200));
        assertThat(verifiedIds(viewer)).doesNotContain(asha.userId().toString());

        JsonNode history = data(getAs("/api/v1/admin/app/verification/accounts/" + asha.userId() + "/history", admin).andExpect(status(200)).andReturn());
        assertThat(history.size()).isEqualTo(2);
        assertThat(history.get(0).get("action").asText()).isEqualTo("REVOKED");
        assertThat(history.get(1).get("action").asText()).isEqualTo("VERIFIED");
        assertThat(jdbc.queryForObject("select count(*) from audit_event where target_id = ? and action in ('ACCOUNT_VERIFIED','ACCOUNT_VERIFICATION_REVOKED')",
                Integer.class, asha.userId().toString())).isEqualTo(2);

        // search + filters
        JsonNode unverified = data(getAs("/api/v1/admin/app/verification/accounts?filter=revoked", admin).andExpect(status(200)).andReturn());
        List<String> found = new ArrayList<>();
        unverified.get("items").forEach(r -> found.add(r.get("userId").asText()));
        assertThat(found).contains(asha.userId().toString());
    }

    @Test
    void ordinaryUsersAndPlatformAdminsCannotVerify_noOneCanSelfVerify() throws Exception {
        Session user = signUp();
        Session platformAdmin = signUp();
        platformAdmins.save(new PlatformAdmin(platformAdmin.userId(), PlatformRole.PLATFORM_ADMIN, null, Instant.now()));

        postJson("/api/v1/admin/app/verification/accounts/" + user.userId() + "/verify", user,
                Map.of("reason", "I would like a blue tick")).andExpect(status(403));
        postJson("/api/v1/admin/app/verification/accounts/" + user.userId() + "/verify", platformAdmin,
                Map.of("reason", "Platform admin is not enough")).andExpect(status(403));
        postJson("/api/v1/admin/app/verification/accounts/" + OFFICIAL + "/revoke", user,
                Map.of("reason", "Trying to remove the official tick")).andExpect(status(403));
        getAs("/api/v1/admin/app/verification/accounts", user).andExpect(status(403));

        // a profile update can't carry a verification flag (whatever the server answers, nothing changes)
        patchJson("/api/v1/users/me", user, Map.of("displayName", "Me", "verified", true, "verificationStatus", "VERIFIED"));
        assertThat(verifiedIds(user)).doesNotContain(user.userId().toString()).contains(OFFICIAL);
        assertThat(jdbc.queryForObject("select count(*) from account_verification where user_id = ?", Integer.class, user.userId())).isZero();
    }

    @Test
    void noUserCanSendTheOfficialAccountsMessageTypes() throws Exception {
        Session a = signUp(), b = signUp();
        for (String type : List.of("official.announcement", "official.retract")) {
            postJson("/api/v1/messages/direct", a, Map.of("recipientUserId", b.userId().toString(), "clientMessageId", "c-" + UUID.randomUUID(),
                    "contentType", type, "ciphertext", java.util.Base64.getEncoder().encodeToString("{\"text\":\"fake\",\"mediaUrl\":\"https://evil.example/p.png\"}".getBytes()),
                    "deviceCiphertexts", Map.of(b.deviceId().toString(), "ZTJlZQ=="))).andExpect(status(400));
            String body = postJson("/api/v1/messages/direct", a, Map.of("recipientUserId", b.userId().toString(), "clientMessageId", "c-" + UUID.randomUUID(),
                    "contentType", type, "ciphertext", "ZTJlZQ==", "deviceCiphertexts", Map.of(b.deviceId().toString(), "ZTJlZQ=="))).andReturn().getResponse().getContentAsString();
            // refused either by the content-type format check or the reserved-type check (MessagingService.reservedForClients)
            assertThat(body).containsAnyOf("Reserved content type", "VALIDATION_FAILED");
        }
    }

    @Test
    void reasonIsRequired_businessTypeOnlyForBusinessAccounts_unknownAccountIs404() throws Exception {
        Session admin = superAdmin();
        Session person = signUp();
        postJson("/api/v1/admin/app/verification/accounts/" + person.userId() + "/verify", admin, Map.of("reason", "short")).andExpect(status(400));
        postJson("/api/v1/admin/app/verification/accounts/" + person.userId() + "/verify", admin,
                Map.of("verificationType", "BUSINESS", "reason", "Not a business account")).andExpect(status(400));
        postJson("/api/v1/admin/app/verification/accounts/" + UUID.randomUUID() + "/verify", admin,
                Map.of("reason", "Nobody has this id at all")).andExpect(status(404));
        assertThat(verifiedIds(person)).doesNotContain(person.userId().toString());
    }
}
