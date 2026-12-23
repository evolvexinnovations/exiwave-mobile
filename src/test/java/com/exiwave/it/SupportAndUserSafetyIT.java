package com.exiwave.it;

import com.exiwave.connect.domain.ConnectEnums.PlatformRole;
import com.exiwave.connect.domain.ConnectRepositories;
import com.exiwave.connect.domain.PlatformAdmin;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

import java.time.Instant;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * 23 Dec (owner): Help & support asks "report or get help?" about a chat, group, circle or channel; staff answer in the
 * Admin Console and the answer arrives as a chat message from ExiWave. Super admins see full numbers, usernames and
 * locations, and can restrict, remove or delete accounts.
 */
class SupportAndUserSafetyIT extends AbstractIT {
    @Autowired ConnectRepositories.PlatformAdmins platformAdmins;
    @Autowired JdbcTemplate jdbc;

    JsonNode ok(org.springframework.test.web.servlet.ResultActions r) throws Exception {
        var res = r.andReturn();
        assertThat(res.getResponse().getStatus()).as(res.getResponse().getContentAsString()).isEqualTo(200);
        return data(res);
    }
    String fail(org.springframework.test.web.servlet.ResultActions r, int status) throws Exception {
        var res = r.andReturn();
        assertThat(res.getResponse().getStatus()).as(res.getResponse().getContentAsString()).isEqualTo(status);
        return res.getResponse().getContentAsString();
    }

    @Test
    void helpAndReports_reachStaff_andTheAnswerArrivesAsAnExiWaveChat() throws Exception {
        Session asha = signUp(), bad = signUp(), staff = signUp(), platform = signUp();
        platformAdmins.save(new PlatformAdmin(staff.userId(), PlatformRole.SUPER_ADMIN, null, Instant.now()));
        platformAdmins.save(new PlatformAdmin(platform.userId(), PlatformRole.PLATFORM_ADMIN, null, Instant.now()));
        String group = ok(postJson("/api/v1/groups", asha, Map.of("name", "Society chat", "description", ""))).get("id").asText();

        // checks before anything is saved
        fail(postJson("/api/v1/support/requests", asha, Map.of("kind", "HELP", "about", "OTHER", "message", "  ")), 400);
        fail(postJson("/api/v1/support/requests", asha, Map.of("kind", "REPORT", "about", "CHAT", "targetId", bad.userId().toString())), 400);       // no reason chosen
        fail(postJson("/api/v1/support/requests", asha, Map.of("kind", "REPORT", "about", "CHAT", "targetId", asha.userId().toString(), "category", "SPAM")), 400);
        fail(postJson("/api/v1/support/requests", asha, Map.of("kind", "REPORT", "about", "GROUP", "targetId", UUID.randomUUID().toString(), "category", "SPAM")), 404);

        // a report about a chat (and block) + a help request about a group
        JsonNode rep = ok(postJson("/api/v1/support/requests", asha, Map.of("kind", "REPORT", "about", "CHAT", "targetId", bad.userId().toString(),
                "targetName", "Unknown +91…", "category", "HARASSMENT", "message", "Keeps sending threats", "alsoBlock", true)));
        assertThat(rep.get("state").asText()).isEqualTo("OPEN");
        ok(postJson("/api/v1/support/requests", asha, Map.of("kind", "HELP", "about", "GROUP", "targetId", group, "targetName", "Society chat", "message", "How do I make someone admin?")));
        // the report was also filed as an abuse report against that person
        assertThat(jdbc.queryForObject("select count(*) from abuse_report where reported_user_id = ? and category = 'HARASSMENT'", Integer.class, bad.userId())).isEqualTo(1);
        assertThat(ok(getAs("/api/v1/support/requests", asha))).hasSize(2);
        assertThat(ok(getAs("/api/v1/support/requests", bad))).isEmpty();   // nothing visible to the reported person

        // staff only
        fail(getAs("/api/v1/admin/support/requests", asha), 403);
        JsonNode list = ok(getAs("/api/v1/admin/support/requests?state=OPEN", staff)).get("items");
        JsonNode help = null;
        for (JsonNode r : list) if (r.get("userId").asText().equals(asha.userId().toString()) && "HELP".equals(r.get("kind").asText())) help = r;
        assertThat(help).isNotNull();
        assertThat(help.get("targetNow").asText()).isEqualTo("Society chat");
        assertThat(help.get("phone").asText()).isEqualTo(asha.phone());                  // super admin: full number
        JsonNode pv = ok(getAs("/api/v1/admin/support/requests?state=OPEN", platform)).get("items");
        assertThat(pv.toString()).doesNotContain(asha.phone()).contains("••••");         // platform admin: masked

        // answer → a chat message from ExiWave to Asha, and "My requests" shows it
        ok(postJson("/api/v1/admin/support/requests/" + help.get("id").asText() + "/reply", staff, Map.of("text", "Open the group, tap a member, then Make admin.", "close", false)));
        JsonNode envs = ok(getAs("/api/v1/messages/sync?limit=50", asha)).get("envelopes");
        assertThat(envs.toString()).contains("official.announcement");
        String body = null;
        for (JsonNode e : envs) if ("official.announcement".equals(e.path("contentType").asText()))
            body = new String(Base64.getDecoder().decode(e.get("ciphertext").asText()));
        assertThat(body).contains("ExiWave Support").contains("Make admin");
        JsonNode mine = ok(getAs("/api/v1/support/requests", asha));
        assertThat(mine.toString()).contains("ANSWERED").contains("Make admin");
        // close the report: its abuse report is marked reviewed
        ok(postJson("/api/v1/admin/support/requests/" + rep.get("id").asText() + "/state", staff, Map.of("state", "CLOSED")));
        assertThat(jdbc.queryForObject("select state from abuse_report where reported_user_id = ?", String.class, bad.userId())).isEqualTo("REVIEWED");
    }

    @Test
    void superAdminSeesNumbersUsernamesAndLocation_andCanRestrictRemoveOrDelete() throws Exception {
        Session staff = signUp(), platform = signUp(), ravi = signUp(), gone = signUp();
        platformAdmins.save(new PlatformAdmin(staff.userId(), PlatformRole.SUPER_ADMIN, null, Instant.now()));
        platformAdmins.save(new PlatformAdmin(platform.userId(), PlatformRole.PLATFORM_ADMIN, null, Instant.now()));
        String handle = "ravi" + UUID.randomUUID().toString().substring(0, 6).replace("-", "");
        jdbc.update("update app_user set username = ?, city = 'Hyderabad', state_region = 'Telangana', country = 'India' where id = ?", handle, ravi.userId());

        // super admin: by username, with the full number and location; the list view is audited
        JsonNode r = ok(getAs("/api/v1/admin/users?q=@" + handle, staff)).get("items").get(0);
        assertThat(r.get("userId").asText()).isEqualTo(ravi.userId().toString());
        assertThat(r.get("phoneNumber").asText()).isEqualTo(ravi.phone());
        assertThat(r.get("username").asText()).isEqualTo(handle);
        assertThat(r.get("profileLocation").asText()).isEqualTo("Hyderabad, Telangana, India");
        assertThat(r.get("lastSignInAt").isNull()).isFalse();   // sign-up counts as a sign-in
        assertThat(jdbc.queryForObject("select count(*) from audit_event where actor_user_id = ? and action = 'ADMIN_VIEWED_USER_DIRECTORY'", Integer.class, staff.userId())).isGreaterThan(0);
        // by part of the number (super admin only)
        String last6 = ravi.phone().substring(ravi.phone().length() - 6);
        assertThat(ok(getAs("/api/v1/admin/users?q=" + last6, staff)).get("items").toString()).contains(ravi.userId().toString());
        // platform admin: no full number
        JsonNode p = ok(getAs("/api/v1/admin/users?q=@" + handle, platform)).get("items").get(0);
        assertThat(p.path("phoneNumber").isMissingNode() || p.path("phoneNumber").isNull()).isTrue();
        assertThat(p.toString()).doesNotContain(ravi.phone());
        fail(postJson("/api/v1/admin/users/" + ravi.userId() + "/remove", platform, Map.of("reason", "x")), 403);

        // restrict (suspend) → can't use the app; reinstate
        ok(postJson("/api/v1/admin/users/" + ravi.userId() + "/suspension", staff, Map.of("suspended", true, "reason", "spam wave")));
        assertThat(getAs("/api/v1/users/me", ravi).andReturn().getResponse().getStatus()).isEqualTo(401);
        ok(postJson("/api/v1/admin/users/" + ravi.userId() + "/suspension", staff, Map.of("suspended", false, "reason", "checked")));

        // remove → closed now, erased after the grace period; can be reinstated
        JsonNode removed = ok(postJson("/api/v1/admin/users/" + ravi.userId() + "/remove", staff, Map.of("reason", "fake account")));
        assertThat(removed.get("state").asText()).isEqualTo("DELETION_REQUESTED");
        assertThat(removed.get("removalAt").isNull()).isFalse();
        ok(postJson("/api/v1/admin/users/" + ravi.userId() + "/suspension", staff, Map.of("suspended", false, "reason", "mistake")));
        assertThat(jdbc.queryForObject("select state from app_user where id = ?", String.class, ravi.userId())).isEqualTo("ACTIVE");

        // delete now: needs DELETE typed; staff and self can't be deleted; then the account is erased
        fail(postJson("/api/v1/admin/users/" + gone.userId() + "/delete", staff, Map.of("reason", "illegal content", "confirm", "delete")), 400);
        fail(postJson("/api/v1/admin/users/" + platform.userId() + "/delete", staff, Map.of("reason", "x", "confirm", "DELETE")), 422);
        fail(postJson("/api/v1/admin/users/" + staff.userId() + "/delete", staff, Map.of("reason", "x", "confirm", "DELETE")), 400);
        ok(postJson("/api/v1/admin/users/" + gone.userId() + "/delete", staff, Map.of("reason", "illegal content", "confirm", "DELETE")));
        assertThat(jdbc.queryForObject("select state from app_user where id = ?", String.class, gone.userId())).isEqualTo("DELETED");
        assertThat(jdbc.queryForObject("select phone_e164 from app_user where id = ?", String.class, gone.userId())).isNull();
        assertThat(jdbc.queryForObject("select count(*) from audit_event where action = 'ACCOUNT_DELETED_BY_ADMIN' and target_id = ?", Integer.class, gone.userId().toString())).isEqualTo(1);
    }
}
