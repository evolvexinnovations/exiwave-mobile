package com.exiwave.it;

import com.exiwave.connect.domain.ConnectEnums.PlatformRole;
import com.exiwave.connect.domain.ConnectRepositories;
import com.exiwave.connect.domain.PlatformAdmin;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

import java.time.Instant;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * EXI-SIP for the phone (4 Dec pm): phone-number privacy (Privacy Guard) and the three phone-side switches the
 * Super Admin controls (QR checks, unknown-sender warnings, unsafe-file warnings). Real Postgres + HTTP API.
 */
class SipMobile1204IT extends AbstractIT {
    @Autowired JdbcTemplate jdbc;
    @Autowired ConnectRepositories.PlatformAdmins platformAdmins;

    private Session admin(PlatformRole role) throws Exception {
        Session s = signUp();
        platformAdmins.save(new PlatformAdmin(s.userId(), role, null, Instant.now()));
        return s;
    }

    private JsonNode profile(Session viewer, Session owner) throws Exception {
        return data(getAs("/api/v1/contacts/profile/" + owner.userId(), viewer).andExpect(status(200)).andReturn());
    }

    /** Hidden = not sent at all (responses leave nulls out). */
    private static boolean hidden(JsonNode profile) { return profile.get("phoneNumber") == null || profile.get("phoneNumber").isNull(); }

    @Test
    void phoneNumberFollowsTheOwnersChoice() throws Exception {
        Session owner = signUp(), saved = signUp(), stranger = signUp();
        String number = data(getAs("/api/v1/users/me", owner).andExpect(status(200)).andReturn()).get("phoneNumber").asText();
        assertThat(number).startsWith("+");

        // Default stays as before: everyone who can open the profile sees the number.
        assertThat(data(getAs("/api/v1/users/me", owner).andReturn()).get("phoneVisibility").asText()).isEqualTo("EVERYONE");
        assertThat(profile(stranger, owner).get("phoneNumber").asText()).isEqualTo(number);

        // CONTACTS = people the owner saved.
        postJson("/api/v1/contacts", owner, Map.of("userId", saved.userId())).andExpect(status(200));
        JsonNode me = data(patchJson("/api/v1/users/me", owner, Map.of("phoneVisibility", "CONTACTS")).andExpect(status(200)).andReturn());
        assertThat(me.get("phoneVisibility").asText()).isEqualTo("CONTACTS");
        assertThat(profile(saved, owner).get("phoneNumber").asText()).isEqualTo(number);
        assertThat(hidden(profile(stranger, owner))).isTrue();
        // The stranger saving the owner doesn't unlock it (the owner's address book decides).
        postJson("/api/v1/contacts", stranger, Map.of("userId", owner.userId())).andExpect(status(200));
        assertThat(hidden(profile(stranger, owner))).isTrue();

        // NOBODY.
        patchJson("/api/v1/users/me", owner, Map.of("phoneVisibility", "NOBODY")).andExpect(status(200));
        assertThat(hidden(profile(saved, owner))).isTrue();
        // You always see your own, and the rest of the profile is unaffected.
        assertThat(profile(owner, owner).get("phoneNumber").asText()).isEqualTo(number);
        assertThat(profile(saved, owner).get("id").asText()).isEqualTo(owner.userId().toString());

        // Bad values are refused; other profile edits leave the choice alone.
        patchJson("/api/v1/users/me", owner, Map.of("phoneVisibility", "FRIENDS")).andExpect(status(400));
        patchJson("/api/v1/users/me", owner, Map.of("about", "Hello")).andExpect(status(200));
        assertThat(data(getAs("/api/v1/users/me", owner).andReturn()).get("phoneVisibility").asText()).isEqualTo("NOBODY");
        assertThat(jdbc.queryForObject("select phone_visibility from app_user where id = ?::uuid", String.class, owner.userId())).isEqualTo("NOBODY");
    }

    @Test
    void phoneSideSwitchesReachTheAppAndOnlySuperAdminsChangeThem() throws Exception {
        Session user = signUp(), platform = admin(PlatformRole.PLATFORM_ADMIN), sup = admin(PlatformRole.SUPER_ADMIN);
        JsonNode p = data(getAs("/api/v1/sip/client-policy", user).andExpect(status(200)).andReturn());
        assertThat(p.get("qrCheck").asBoolean()).isTrue();
        assertThat(p.get("unknownSenderWarning").asBoolean()).isTrue();
        assertThat(p.get("unsafeFileWarning").asBoolean()).isTrue();

        // The app's staff check: platform role from /connect/me (null for everyone else).
        JsonNode plain = data(getAs("/api/v1/connect/me", user).andExpect(status(200)).andReturn());
        assertThat(plain.get("platformRole") == null || plain.get("platformRole").isNull()).isTrue();   // nulls are left out of responses
        assertThat(data(getAs("/api/v1/connect/me", sup).andExpect(status(200)).andReturn()).get("platformRole").asText()).isEqualTo("SUPER_ADMIN");

        // They are listed for the configuration screen.
        JsonNode list = data(getAs("/api/v1/admin/sip/policies", platform).andExpect(status(200)).andReturn());
        java.util.Set<String> keys = new java.util.HashSet<>();
        list.forEach(x -> keys.add(x.get("key").asText()));
        assertThat(keys).contains("qr", "unknown_sender", "unsafe_files");
        getAs("/api/v1/admin/sip/policies", user).andExpect(status(403));

        Map<String, Object> off = Map.of("enabled", false, "settings", Map.of(), "reason", "Testing the QR switch from the phone");
        putJson("/api/v1/admin/sip/policies/qr", user, off).andExpect(status(403));
        putJson("/api/v1/admin/sip/policies/qr", platform, off).andExpect(status(403));
        try {
            putJson("/api/v1/admin/sip/policies/qr", sup, off).andExpect(status(200));
            putJson("/api/v1/admin/sip/policies/unsafe_files", sup, Map.of("enabled", false, "settings", Map.of(), "reason", "Testing the file switch from the phone")).andExpect(status(200));
            JsonNode after = data(getAs("/api/v1/sip/client-policy", user).andExpect(status(200)).andReturn());
            assertThat(after.get("qrCheck").asBoolean()).isFalse();
            assertThat(after.get("unsafeFileWarning").asBoolean()).isFalse();
            assertThat(after.get("unknownSenderWarning").asBoolean()).isTrue();   // independent switches
            assertThat(after.get("urlCheck").asBoolean()).isTrue();               // chat links unaffected by the QR switch
            // Settings these policies don't have are refused (no typo can switch something else).
            putJson("/api/v1/admin/sip/policies/qr", sup, Map.of("enabled", true, "settings", Map.of("mode", "ENFORCE"), "reason", "Testing an unknown setting")).andExpect(status(400));
            assertThat(jdbc.queryForObject("select count(*) from audit_event where action = 'SIP_POLICY_SAVED' and target_id in ('qr','unsafe_files') and actor_user_id = ?::uuid",
                    Integer.class, sup.userId())).isEqualTo(2);
        } finally {
            deleteAs("/api/v1/admin/sip/policies/qr?reason=Back%20to%20the%20default%20after%20test", sup).andExpect(status(200));
            deleteAs("/api/v1/admin/sip/policies/unsafe_files?reason=Back%20to%20the%20default%20after%20test", sup).andExpect(status(200));
        }
        assertThat(data(getAs("/api/v1/sip/client-policy", user).andReturn()).get("qrCheck").asBoolean()).isTrue();
    }
}
