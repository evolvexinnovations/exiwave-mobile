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
        assertThat(grp.get("reporterPhone").asText()).contains("••••");

        // dismiss the group report; filter by status / module
        ok(postJson("/api/v1/admin/reports/all/" + grp.get("source").asText() + "/" + grp.get("id").asText() + "/status", staff, Map.of("status", "DISMISSED")));
        JsonNode dismissed = ok(getAs("/api/v1/admin/reports/all?status=DISMISSED&module=GROUP&size=100", staff)).get("items");
        assertThat(dismissed.toString()).contains(grp.get("id").asText());
        assertThat(jdbc.queryForObject("select state from abuse_report where id = ?", String.class, UUID.fromString(grp.get("id").asText()))).isEqualTo("DISMISSED");
    }
}
