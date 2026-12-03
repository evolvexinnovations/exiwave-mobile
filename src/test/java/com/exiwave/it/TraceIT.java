package com.exiwave.it;

import com.exiwave.connect.domain.ConnectEnums.PlatformRole;
import com.exiwave.connect.domain.ConnectRepositories;
import com.exiwave.connect.domain.PlatformAdmin;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

import java.time.Instant;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** 3 Dec: sign-in history (IP, GPS), private address, forward origins — the person sees their own; super admins see any, audited. */
class TraceIT extends AbstractIT {
    @Autowired JdbcTemplate jdbc;
    @Autowired ConnectRepositories.PlatformAdmins platformAdmins;

    @Test
    void signInIsRecordedWithIpAndLocationAndAddressStaysPrivate() throws Exception {
        Session a = signUp();
        JsonNode logins = data(getAs("/api/v1/me/logins", a).andExpect(status(200)).andReturn());
        assertThat(logins.size()).isGreaterThanOrEqualTo(1);
        assertThat(logins.get(0).get("method").asText()).isEqualTo("OTP");
        assertThat(logins.get(0).get("ip").asText()).startsWith("10.");
        assertThat(logins.get(0).get("deviceId").asText()).isEqualTo(a.deviceId().toString());
        // GPS (only sent when the person allowed location).
        JsonNode saved = data(postJson("/api/v1/me/login-location", a, Map.of("latitude", 17.385, "longitude", 78.4867, "accuracyM", 25)).andExpect(status(200)).andReturn());
        assertThat(saved.get("saved").asBoolean()).isTrue();
        assertThat(data(getAs("/api/v1/me/logins", a).andExpect(status(200)).andReturn()).get(0).get("latitude").asDouble()).isEqualTo(17.385);
        postJson("/api/v1/me/login-location", a, Map.of("latitude", 95, "longitude", 0)).andExpect(status(400));
        // Address: saved, read back, never on the public profile.
        JsonNode d = data(putJson("/api/v1/me/private-details", a, Map.of("addressLine", "Flat 2, Road 5", "city", "Hyderabad", "state", "Telangana",
                "postalCode", "500081", "country", "India")).andExpect(status(200)).andReturn());
        assertThat(d.get("city").asText()).isEqualTo("Hyderabad");
        Session b = signUp();
        String profile = getAs("/api/v1/contacts/profile/" + a.userId(), b).andReturn().getResponse().getContentAsString();
        assertThat(profile).doesNotContain("Road 5").doesNotContain("500081");
        // A token refresh is not a sign-in.
        int before = jdbc.queryForObject("select count(*) from login_event where user_id = ?", Integer.class, a.userId());
        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post("/api/v1/auth/refresh").header("X-Refresh-Token", a.refreshToken()))
                .andExpect(status(200));
        assertThat(jdbc.queryForObject("select count(*) from login_event where user_id = ?", Integer.class, a.userId())).isEqualTo(before);
    }

    @Test
    void forwardsPointToTheFirstSenderAndOnlySuperAdminsCanLookWithAReason() throws Exception {
        Session origin = signUp(), b = signUp(), c = signUp(), d = signUp();
        // B forwards a message it got from ORIGIN (first forward) to C.
        JsonNode f1 = data(postJson("/api/v1/forwards", b, Map.of("clientMessageId", "fw-1-" + UUID.randomUUID(), "toUserId", c.userId().toString(),
                "originUserId", origin.userId().toString(), "sourceMessageId", "orig-msg-77", "hops", 1)).andExpect(status(200)).andReturn());
        String originId = f1.get("originId").asText();
        assertThat(f1.get("manyTimes").asBoolean()).isFalse();
        // C forwards it on (the origin id travels inside the encrypted message) — many times by now.
        JsonNode f2 = data(postJson("/api/v1/forwards", c, Map.of("clientMessageId", "fw-2-" + UUID.randomUUID(), "toUserId", d.userId().toString(),
                "originId", originId, "hops", 5)).andExpect(status(200)).andReturn());
        assertThat(f2.get("originId").asText()).isEqualTo(originId);
        assertThat(f2.get("manyTimes").asBoolean()).isTrue();
        // Same original forwarded again by someone else → same origin.
        JsonNode f3 = data(postJson("/api/v1/forwards", d, Map.of("clientMessageId", "fw-3-" + UUID.randomUUID(), "toUserId", b.userId().toString(),
                "originUserId", origin.userId().toString(), "sourceMessageId", "orig-msg-77", "hops", 1)).andExpect(status(200)).andReturn());
        assertThat(f3.get("originId").asText()).isEqualTo(originId);
        // Bad requests.
        postJson("/api/v1/forwards", b, Map.of("clientMessageId", "x1", "hops", 1, "originUserId", origin.userId().toString(), "sourceMessageId", "m")).andExpect(status(400));
        postJson("/api/v1/forwards", b, Map.of("clientMessageId", "x2", "toUserId", c.userId().toString(), "originId", UUID.randomUUID().toString(), "hops", 2)).andExpect(status(404));

        // Ordinary users and platform admins (not super) are refused.
        getAs("/api/v1/admin/forwards/" + originId + "?reason=police%20request%20no%2012", b).andExpect(status(403));
        Session admin = signUp();
        platformAdmins.save(new PlatformAdmin(admin.userId(), PlatformRole.PLATFORM_ADMIN, null, Instant.now()));
        getAs("/api/v1/admin/forwards/" + originId + "?reason=police%20request%20no%2012", admin).andExpect(status(403));
        Session sup = signUp();
        platformAdmins.save(new PlatformAdmin(sup.userId(), PlatformRole.SUPER_ADMIN, null, Instant.now()));
        // A reason is required.
        getAs("/api/v1/admin/forwards/" + originId + "?reason=x", sup).andExpect(status(400));
        JsonNode t = data(getAs("/api/v1/admin/forwards/" + originId + "?reason=Complaint%20T-1042%20from%20recipient", sup).andExpect(status(200)).andReturn());
        assertThat(t.get("originator").get("userId").asText()).isEqualTo(origin.userId().toString());
        assertThat(t.get("originator").get("phoneNumber").asText()).isEqualTo(origin.phone());
        assertThat(t.get("forwardCount").asInt()).isEqualTo(3);
        assertThat(t.get("maxHops").asInt()).isEqualTo(5);
        assertThat(jdbc.queryForObject("select count(*) from audit_event where action = 'ADMIN_VIEWED_FORWARD_TRACE' and target_id = ?", Integer.class, originId)).isEqualTo(1);

        // Person data: phone, address, devices, sign-ins.
        putJson("/api/v1/me/private-details", origin, Map.of("city", "Vijayawada")).andExpect(status(200));
        JsonNode p = data(getAs("/api/v1/admin/people/" + origin.userId() + "/data?reason=Complaint%20T-1042%20from%20recipient", sup).andExpect(status(200)).andReturn());
        assertThat(p.get("phoneNumber").asText()).isEqualTo(origin.phone());
        assertThat(p.get("address").get("city").asText()).isEqualTo("Vijayawada");
        assertThat(p.get("devices").size()).isGreaterThanOrEqualTo(1);
        assertThat(p.get("logins").get(0).get("ip").asText()).startsWith("10.");
        assertThat(p.get("forwards").get("originated").asInt()).isEqualTo(1);
        assertThat(jdbc.queryForObject("select count(*) from audit_event where action = 'ADMIN_VIEWED_PERSONAL_DATA' and target_id = ?", Integer.class, origin.userId().toString())).isEqualTo(1);
        getAs("/api/v1/admin/people/" + origin.userId() + "/data?reason=Complaint%20T-1042", admin).andExpect(status(403));
        getAs("/api/v1/admin/people/" + origin.userId() + "/data", sup).andExpect(status(400));
    }
}
