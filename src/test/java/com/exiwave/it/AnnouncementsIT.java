package com.exiwave.it;

import com.exiwave.connect.domain.ConnectEnums.PlatformRole;
import com.exiwave.connect.domain.ConnectRepositories;
import com.exiwave.connect.domain.PlatformAdmin;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

import java.time.Instant;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/** 11 Dec, announcements phase 1: choose destinations, title, real totals, delete with only some legs. */
class AnnouncementsIT extends AbstractIT {
    private static final String CHANNEL = "00000000-0000-0000-0000-00000000ff1d";
    @Autowired JdbcTemplate jdbc;
    @Autowired ConnectRepositories.PlatformAdmins platformAdmins;

    private Session superAdmin() throws Exception {
        Session s = signUp();
        platformAdmins.save(new PlatformAdmin(s.userId(), PlatformRole.SUPER_ADMIN, null, Instant.now()));
        return s;
    }

    /** The API leaves empty fields out of its JSON. */
    private static boolean absent(JsonNode n, String field) { return n.path(field).isMissingNode() || n.path(field).isNull(); }

    private boolean officialChatArrived(Session user, String text) throws Exception {
        // 11 Dec (CI): the chat leg goes to EVERY active user in batches; the CI database holds thousands of test
        // users, so allow up to 30 s (it took longer than the old 4 s there).
        for (int i = 0; i < 300; i++) {
            JsonNode envs = data(getAs("/api/v1/messages/sync?limit=100", user).andExpect(status(200)).andReturn()).get("envelopes");
            for (JsonNode e : envs) if ("official.announcement".equals(e.get("contentType").asText())
                    && new String(java.util.Base64.getDecoder().decode(e.get("ciphertext").asText())).contains(text)) return true;
            Thread.sleep(100);
        }
        return false;
    }

    @Test
    void channelOnly_goesOnlyToTheChannel_withTheTitleInBold() throws Exception {
        Session admin = superAdmin();
        Session user = signUp();
        String text = "Channel only " + System.nanoTime();
        JsonNode r = data(postJson("/api/v1/admin/app/announcements", admin, Map.of("title", "Big news", "text", text,
                "reason", "Testing destinations only", "destinations", List.of("CHANNEL"))).andExpect(status(200)).andReturn());
        assertThat(absent(r, "channelPostId")).isFalse();
        assertThat(absent(r, "statusId")).isTrue();
        assertThat(jdbc.queryForObject("select text from channel_post where id = ?::uuid", String.class, r.get("channelPostId").asText()))
                .isEqualTo("*Big news*\n\n" + text);
        assertThat(officialChatArrived(user, text)).as("no chat copy for a channel-only announcement").isFalse();
        JsonNode posts = data(getAs("/api/v1/channels/" + CHANNEL + "/posts", user).andExpect(status(200)).andReturn());
        assertThat(posts.toString()).contains(text);
    }

    @Test
    void chatAndStatus_reachUsers_andTheConsoleShowsRealTotals() throws Exception {
        Session admin = superAdmin();
        Session user = signUp();
        String text = "Chat and status " + System.nanoTime();
        JsonNode r = data(postJson("/api/v1/admin/app/announcements", admin, Map.of("text", text, "reason", "Testing chat and status",
                "destinations", List.of("CHAT", "STATUS"))).andExpect(status(200)).andReturn());
        assertThat(absent(r, "channelPostId")).isTrue();
        assertThat(absent(r, "statusId")).isFalse();
        assertThat(officialChatArrived(user, text)).isTrue();
        String id = r.get("announcementId").asText();
        Integer sent = null;
        for (int i = 0; i < 300 && sent == null; i++) { sent = jdbc.queryForObject("select chat_sent from official_announcement where id = ?::uuid", Integer.class, id); if (sent == null) Thread.sleep(100); }
        assertThat(sent).isNotNull().isPositive();

        JsonNode list = data(getAs("/api/v1/admin/app/announcements", admin).andExpect(status(200)).andReturn());
        assertThat(list.get("totals").get("published").asInt()).isPositive();
        JsonNode row = null;
        for (JsonNode it : list.get("items")) if (id.equals(it.get("announcementId").asText())) row = it;
        assertThat(row).isNotNull();
        assertThat(row.get("destinations").asText()).isEqualTo("CHAT,STATUS");
        assertThat(row.get("audienceSize").asInt()).isPositive();
        assertThat(row.get("status").asText()).isEqualTo("PUBLISHED");

        // deleting an announcement without a channel post works (only its own legs are pulled back)
        postJson("/api/v1/admin/app/announcements/" + id + "/remove", admin, Map.of("reason", "Testing delete of two legs")).andExpect(status(200));
        assertThat(jdbc.queryForObject("select deleted_at is not null from status_post where id = ?::uuid", Boolean.class, r.get("statusId").asText())).isTrue();
    }

    @Test
    void validation_andOnlySuperAdmins() throws Exception {
        Session admin = superAdmin();
        Session user = signUp();
        postJson("/api/v1/admin/app/announcements", admin, Map.of("text", "hello there", "reason", "Testing a bad destination",
                "destinations", List.of("EMAIL"))).andExpect(status(400));
        postJson("/api/v1/admin/app/announcements", admin, Map.of("text", "hello there", "reason", "Testing a foreign media key",
                "mediaKey", "users/someone/photo.jpg", "mediaType", "image")).andExpect(status(400));
        postJson("/api/v1/admin/app/announcements", user, Map.of("text", "hello there", "reason", "I am not an admin at all")).andExpect(status(403));
        getAs("/api/v1/admin/app/announcements/audience", user).andExpect(status(403));
        JsonNode aud = data(getAs("/api/v1/admin/app/announcements/audience", admin).andExpect(status(200)).andReturn());
        assertThat(aud.get("activeUsers").asLong()).isPositive();
    }
}
