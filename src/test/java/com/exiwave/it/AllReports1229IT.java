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
 * 29 Dec (tester row 45): reports from every module — a person, a group, a status/channel report made inside the app,
 * Help & support reports — appear in ONE Super Admin list, with module, reason, note, reporter, date and status, and
 * can be marked reviewed / dismissed.
 */
class AllReports1229IT extends AbstractIT {
    @Autowired ConnectRepositories.PlatformAdmins platformAdmins;
    @Autowired JdbcTemplate jdbc;

    private JsonNode ok(org.springframework.test.web.servlet.ResultActions r) throws Exception {
        var res = r.andReturn();
        assertThat(res.getResponse().getStatus()).as(res.getResponse().getContentAsString()).isEqualTo(200);
        return data(res);
    }

    @Test
    void reportsFromEveryModuleShowInOneList() throws Exception {
        Session asha = signUp(), bad = signUp(), staff = signUp();
        platformAdmins.save(new PlatformAdmin(staff.userId(), PlatformRole.SUPER_ADMIN, null, Instant.now()));
        String group = ok(postJson("/api/v1/groups", bad, Map.of("name", "Spam group 1229", "description", ""))).get("id").asText();

        // in-app reports (abuse_report): a person, and a group
        ok(postJson("/api/v1/reports", asha, Map.of("reportedUserId", bad.userId().toString(), "category", "SPAM", "note", "Sends ads all day")));
        ok(postJson("/api/v1/reports", asha, Map.of("groupId", group, "category", "ILLEGAL", "note", "Selling fake documents")));
        // Help & support report (support_request + its abuse copy, listed once)
        ok(postJson("/api/v1/support/requests", asha, Map.of("kind", "REPORT", "about", "CHAT", "targetId", bad.userId().toString(),
                "targetName", "Unknown number", "category", "HARASSMENT", "message", "Threatening messages")));

        assertThat(getAs("/api/v1/admin/reports/all", asha).andReturn().getResponse().getStatus()).isEqualTo(403);
        JsonNode items = ok(getAs("/api/v1/admin/reports/all?size=100", staff)).get("items");
        List<JsonNode> mine = new ArrayList<>();
        for (JsonNode r : items) if (r.get("reporterId").asText().equals(asha.userId().toString())) mine.add(r);
        assertThat(mine).hasSize(3);
        assertThat(mine).extracting(r -> r.get("module").asText() + ":" + r.get("title").asText())
                .containsExactlyInAnyOrder("CHAT:SPAM", "GROUP:ILLEGAL", "CHAT:HARASSMENT");
        JsonNode grp = mine.stream().filter(r -> "GROUP".equals(r.get("module").asText())).findFirst().orElseThrow();
        assertThat(grp.get("target").asText()).isEqualTo("Spam group 1229");
        assertThat(grp.get("description").asText()).isEqualTo("Selling fake documents");
        assertThat(grp.get("status").asText()).isEqualTo("OPEN");
        // 30 Dec (owner): a super admin sees the reporter's FULL number (it was masked for them by mistake)
        assertThat(grp.get("reporterPhone").asText()).isEqualTo(asha.phone());
        assertThat(grp.get("reporter").get("phone").asText()).isEqualTo(asha.phone());

        // dismiss the group report; filter by status / module
        ok(postJson("/api/v1/admin/reports/all/" + grp.get("source").asText() + "/" + grp.get("id").asText() + "/status", staff, Map.of("status", "DISMISSED")));
        JsonNode dismissed = ok(getAs("/api/v1/admin/reports/all?status=DISMISSED&module=GROUP&size=100", staff)).get("items");
        assertThat(dismissed.toString()).contains(grp.get("id").asText());
        assertThat(jdbc.queryForObject("select state from abuse_report where id = ?", String.class, UUID.fromString(grp.get("id").asText()))).isEqualTo("DISMISSED");
    }

    @Test
    void superAdminSeesFullNumbersAndWhereReporterAndReportedAre() throws Exception {
        Session asha = signUp(), bad = signUp(), staff = signUp(), helper = signUp();
        platformAdmins.save(new PlatformAdmin(staff.userId(), PlatformRole.SUPER_ADMIN, null, Instant.now()));
        platformAdmins.save(new PlatformAdmin(helper.userId(), PlatformRole.PLATFORM_ADMIN, null, Instant.now()));
        // Asha's phone sent its location at sign-in (she allowed it); the other person's last sign-in only has an IP.
        jdbc.update("update login_event set latitude = 17.3850, longitude = 78.4867, accuracy_m = 25, located_at = now() where user_id = ?", asha.userId());
        jdbc.update("update login_event set ip = '49.205.100.7', city = null, region = null, country = null where user_id = ?", bad.userId());
        jdbc.update("update app_user set city = 'Hyderabad', state_region = 'Telangana', country = 'India' where id = ?", asha.userId());

        String tag = "Threats 1230 " + java.util.UUID.randomUUID(); // unique: the test database keeps earlier runs' reports
        ok(postJson("/api/v1/reports", asha, Map.of("reportedUserId", bad.userId().toString(), "category", "HARASSMENT", "note", tag)));
        ok(postJson("/api/v1/support/requests", asha, Map.of("kind", "HELP", "about", "OTHER", "message", "How do I export a chat? " + tag)));

        JsonNode row = null;
        for (JsonNode r : ok(getAs("/api/v1/admin/reports/all?size=100", staff)).get("items"))
            if (r.get("description").asText().equals(tag)) row = r;
        assertThat(row).isNotNull();
        assertThat(row.get("reporterPhone").asText()).isEqualTo(asha.phone());
        JsonNode reporter = row.get("reporter"), reported = row.get("reported");
        assertThat(reporter.get("phone").asText()).isEqualTo(asha.phone());
        assertThat(reporter.get("profilePlace").asText()).isEqualTo("Hyderabad, Telangana, India");
        assertThat(reporter.get("gpsLatitude").asDouble()).isEqualTo(17.385);
        assertThat(reported.get("phone").asText()).isEqualTo(bad.phone());
        assertThat(reported.get("lastSignInIp").asText()).isEqualTo("49.205.100.7");

        // help requests: the sender's number and places
        JsonNode help = null;
        for (JsonNode r : ok(getAs("/api/v1/admin/support/requests?size=100", staff)).get("items"))
            if (r.get("message").asText().equals("How do I export a chat? " + tag)) help = r;
        assertThat(help).isNotNull();
        assertThat(help.get("person").get("phone").asText()).isEqualTo(asha.phone());
        assertThat(help.get("person").get("gpsLongitude").asDouble()).isEqualTo(78.4867);

        // a platform admin (not super): masked numbers, no places
        String pv = ok(getAs("/api/v1/admin/reports/all?size=100", helper)).toString();
        assertThat(pv).doesNotContain(asha.phone()).doesNotContain(bad.phone()).doesNotContain("49.205.100.7").doesNotContain("17.385");
        String ph = ok(getAs("/api/v1/admin/support/requests?size=100", helper)).toString();
        assertThat(ph).doesNotContain(asha.phone()).doesNotContain("78.4867");

        // Users & Roles: last sign-in place falls back to GPS / IP when CloudFront gave no place
        String dir = ok(getAs("/api/v1/admin/users?q=" + bad.phone().substring(bad.phone().length() - 6) + "&size=20", staff)).toString();
        assertThat(dir).contains("IP 49.205.100.7");
    }

    /** 30 Dec (owner): reports and help about a status, a circle and a channel reach Super Admin too. */
    @Test
    void statusCircleChannelReportsAndStatusHelpReachSuperAdmin() throws Exception {
        Session asha = signUp(), bad = signUp(), staff = signUp();
        platformAdmins.save(new PlatformAdmin(staff.userId(), PlatformRole.SUPER_ADMIN, null, Instant.now()));
        String tag = UUID.randomUUID().toString().substring(0, 6);
        String status = ok(postJson("/api/v1/status", bad, Map.of("contentType", "text", "ciphertext", "eyJ0ZXh0IjoiaGkifQ==", "audience", "CONTACTS"))).get("id").asText();
        String circle = ok(postJson("/api/v1/circles", bad, Map.of("name", "Bad circle " + tag, "description", ""))).get("id").asText();
        var chRes = postJson("/api/v1/channels", bad, Map.of("name", "Bad channel " + tag, "description", "")).andReturn();
        String channel = chRes.getResponse().getStatus() == 200 ? data(chRes).get("id").asText() : null;

        ok(postJson("/api/v1/reports", asha, Map.of("statusId", status, "reportedUserId", bad.userId().toString(), "category", "HARASSMENT", "note", "status " + tag)));
        ok(postJson("/api/v1/reports", asha, Map.of("communityId", circle, "category", "SPAM", "note", "circle " + tag)));
        if (channel != null) ok(postJson("/api/v1/reports", asha, Map.of("channelId", channel, "category", "ILLEGAL", "note", "channel " + tag)));
        // Help & support: a status report and a help question about statuses
        ok(postJson("/api/v1/support/requests", asha, Map.of("kind", "REPORT", "about", "STATUS", "targetId", status, "targetName", "Status", "category", "SPAM", "message", "support status " + tag)));
        ok(postJson("/api/v1/support/requests", asha, Map.of("kind", "HELP", "about", "STATUS", "message", "How do I hide my status " + tag)));
        postJson("/api/v1/support/requests", asha, Map.of("kind", "REPORT", "about", "STATUS", "targetId", UUID.randomUUID().toString(), "category", "SPAM", "message", "x")).andExpect(status(404));

        JsonNode items = ok(getAs("/api/v1/admin/reports/all?size=100", staff)).get("items");
        List<String> got = new ArrayList<>();
        for (JsonNode r : items) if (r.get("reporterId").asText().equals(asha.userId().toString())) got.add(r.get("module").asText() + ":" + r.get("description").asText());
        assertThat(got).contains("STATUS:status " + tag, "CIRCLE:circle " + tag, "STATUS:support status " + tag);
        if (channel != null) assertThat(got).contains("CHANNEL:channel " + tag);
        JsonNode st = null;
        for (JsonNode r : items) if (("status " + tag).equals(r.get("description").asText())) st = r;
        assertThat(st.get("reported").get("phone").asText()).isEqualTo(bad.phone()); // who posted it, for super admins
        JsonNode help = ok(getAs("/api/v1/admin/support/requests?kind=HELP&size=100", staff)).get("items");
        assertThat(help.toString()).contains("How do I hide my status " + tag);
    }
}
