package com.exiwave.it;

import com.exiwave.appadmin.UsageStats;
import com.exiwave.connect.domain.ConnectEnums.PlatformRole;
import com.exiwave.connect.domain.ConnectRepositories;
import com.exiwave.connect.domain.PlatformAdmin;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.util.Base64;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** Admin Console → ExiWave App (4 Dec): who can see what, and that every switch and action really works. */
class AppAdminIT extends AbstractIT {
    @Autowired JdbcTemplate jdbc;
    @Autowired ConnectRepositories.PlatformAdmins platformAdmins;
    @Autowired UsageStats usage;

    private Session admin(PlatformRole role) throws Exception {
        Session s = signUp();
        platformAdmins.save(new PlatformAdmin(s.userId(), role, null, Instant.now()));
        return s;
    }

    private static Map<String, Object> why(String r) { return Map.of("reason", r); }

    @Test
    void onlyPlatformAdminsSeeTheAppAdminAndNumbersAreReal() throws Exception {
        Session user = signUp(), platform = admin(PlatformRole.PLATFORM_ADMIN);
        for (String p : new String[]{"/overview", "/groups", "/communities", "/channels", "/games", "/game-bans", "/switches", "/status/reported"})
            getAs("/api/v1/admin/app" + p, user).andExpect(status(403));
        postJson("/api/v1/groups", user, Map.of("name", "Cricket club")).andExpect(status(200));
        usage.count("messages_direct");
        usage.count("messages_direct");
        usage.count("messages_group");
        JsonNode o = data(getAs("/api/v1/admin/app/overview?days=7", platform).andExpect(status(200)).andReturn());
        assertThat(o.get("days").size()).isEqualTo(7);
        assertThat(o.get("days").get(6).asText()).isEqualTo(LocalDate.now(UsageStats.ZONE).toString());
        assertThat(o.get("series").get("messages_direct").get(6).asLong()).isGreaterThanOrEqualTo(2);
        assertThat(o.get("series").get("groups_created").get(6).asLong()).isGreaterThanOrEqualTo(1);
        assertThat(o.get("series").get("sign_ups").get(6).asLong()).isGreaterThanOrEqualTo(2);
        assertThat(o.get("totals").get("groups").asLong()).isGreaterThanOrEqualTo(1);
        assertThat(o.get("platforms").toString()).contains("ANDROID");
        // A number already recorded never goes down when its rows are cleaned up later.
        jdbc.update("update app_daily_stat set value = value + 1000 where day = ? and key = 'groups_created'", java.sql.Date.valueOf(LocalDate.now(UsageStats.ZONE)));
        JsonNode again = data(getAs("/api/v1/admin/app/overview?days=7", platform).andReturn());
        assertThat(again.get("series").get("groups_created").get(6).asLong()).isGreaterThanOrEqualTo(1001);
    }

    @Test
    void personAndGroupMembersNeedAReasonAndAreAuditedAndShowNoPhoneOrContent() throws Exception {
        Session a = signUp(), b = signUp(), platform = admin(PlatformRole.PLATFORM_ADMIN);
        String groupId = data(postJson("/api/v1/groups", a, Map.of("name", "Flat 4B neighbours", "inviteUserIds", java.util.List.of(b.userId().toString())))
                .andExpect(status(200)).andReturn()).get("id").asText();
        getAs("/api/v1/admin/app/people/" + a.userId() + "?reason=x", platform).andExpect(status(400));
        JsonNode p = data(getAs("/api/v1/admin/app/people/" + a.userId() + "?reason=Report%20R-77%20check", platform).andExpect(status(200)).andReturn());
        assertThat(p.get("groups").toString()).contains("Flat 4B neighbours");
        assertThat(p.get("devices").get(0).get("platform").asText()).isEqualTo("ANDROID");
        assertThat(p.toString()).doesNotContain(a.phone().substring(3));
        assertThat(jdbc.queryForObject("select count(*) from audit_event where action = 'APP_ADMIN_PERSON_VIEWED' and target_id = ?", Integer.class, a.userId().toString())).isEqualTo(1);

        JsonNode list = data(getAs("/api/v1/admin/app/groups?q=flat 4b", platform).andExpect(status(200)).andReturn());
        assertThat(list.get("items").get(0).get("name").asText()).isEqualTo("Flat 4B neighbours");
        assertThat(list.get("items").get(0).get("members").asInt()).isEqualTo(2);
        getAs("/api/v1/admin/app/groups/" + groupId, platform).andExpect(status(400));
        JsonNode g = data(getAs("/api/v1/admin/app/groups/" + groupId + "?reason=Report%20R-78%20check", platform).andExpect(status(200)).andReturn());
        assertThat(g.get("members").size()).isEqualTo(2);
        assertThat(g.get("members").get(0).get("role").asText()).isEqualTo("OWNER");

        // Removing a group: reason needed, members lose it, reports on it are closed, audited.
        postJson("/api/v1/reports", b, Map.of("groupId", groupId, "category", "SPAM")).andExpect(status(200));
        postJson("/api/v1/admin/app/groups/" + groupId + "/remove", platform, why("short")).andExpect(status(400));
        postJson("/api/v1/admin/app/groups/" + groupId + "/remove", platform, why("Spam ring, report R-78")).andExpect(status(200));
        assertThat(data(getAs("/api/v1/groups", b).andReturn()).toString()).doesNotContain(groupId);
        assertThat(jdbc.queryForObject("select state from abuse_report where group_id = ?::uuid", String.class, groupId)).isEqualTo("ACTIONED");
        postJson("/api/v1/admin/app/groups/" + groupId + "/remove", platform, why("Spam ring, report R-78")).andExpect(status(404));
    }

    @Test
    void channelTakeDownHidesItAndTheOwnerCannotReopen() throws Exception {
        Session owner = signUp(), follower = signUp(), platform = admin(PlatformRole.PLATFORM_ADMIN);
        String name = "Fake lottery " + UUID.randomUUID().toString().substring(0, 6);
        String ch = data(postJson("/api/v1/channels", owner, Map.of("name", name)).andExpect(status(200)).andReturn()).get("id").asText();
        String post = data(postJson("/api/v1/channels/" + ch + "/posts", owner, Map.of("text", "Send 500 to win 5 lakh")).andExpect(status(200)).andReturn()).get("id").asText();
        JsonNode posts = data(getAs("/api/v1/admin/app/channels/" + ch + "/posts", platform).andExpect(status(200)).andReturn());
        assertThat(posts.get(0).get("text").asText()).contains("win 5 lakh");
        postJson("/api/v1/admin/app/channels/" + ch + "/posts/" + post + "/remove", platform, why("Scam post, report R-90")).andExpect(status(200));
        assertThat(data(getAs("/api/v1/admin/app/channels/" + ch + "/posts", platform).andReturn()).size()).isZero();

        postJson("/api/v1/admin/app/channels/" + ch + "/take-down", platform, why("Lottery scam channel")).andExpect(status(200));
        getAs("/api/v1/channels/" + ch, follower).andExpect(status(404));
        postJson("/api/v1/channels/" + ch + "/reopen", owner).andExpect(status(403));
        JsonNode down = data(getAs("/api/v1/admin/app/channels?state=TAKEN_DOWN&q=" + name, platform).andReturn());
        assertThat(down.get("items").get(0).get("takenDownReason").asText()).isEqualTo("Lottery scam channel");
        postJson("/api/v1/admin/app/channels/" + ch + "/restore", platform, why("Appeal accepted A-3")).andExpect(status(200));
        getAs("/api/v1/channels/" + ch, follower).andExpect(status(200));
    }

    @Test
    void featureSwitchesAreSuperAdminOnlyAndReallyStopTheFeature() throws Exception {
        Session user = signUp(), platform = admin(PlatformRole.PLATFORM_ADMIN), sup = admin(PlatformRole.SUPER_ADMIN);
        JsonNode list = data(getAs("/api/v1/admin/app/switches", platform).andExpect(status(200)).andReturn());
        assertThat(list.toString()).contains("GAMES").contains("CHANNEL_CREATE").contains("STATUS_POST");
        Map<String, Object> off = Map.of("enabled", false, "message", "Games are paused for maintenance until 6 pm.", "reason", "Ludo server maintenance");
        putJson("/api/v1/admin/app/switches/GAMES", platform, off).andExpect(status(403));
        putJson("/api/v1/admin/app/switches/NOPE", sup, off).andExpect(status(404));
        try {
            putJson("/api/v1/admin/app/switches/GAMES", sup, off).andExpect(status(200));
            String body = postJson("/api/v1/games/rooms/solo", user, Map.of("game", "SUDOKU")).andExpect(status(403)).andReturn().getResponse().getContentAsString();
            assertThat(body).contains("FEATURE_DISABLED").contains("paused for maintenance");
        } finally {
            putJson("/api/v1/admin/app/switches/GAMES", sup, Map.of("enabled", true, "reason", "Maintenance finished")).andExpect(status(200));
        }
        postJson("/api/v1/games/rooms/solo", user, Map.of("game", "SUDOKU")).andExpect(status(200));
        // One game only.
        try {
            putJson("/api/v1/admin/app/switches/GAME_SUDOKU", sup, Map.of("enabled", false, "reason", "Sudoku puzzle bug")).andExpect(status(200));
            postJson("/api/v1/games/rooms/solo", user, Map.of("game", "SUDOKU")).andExpect(status(403));
            postJson("/api/v1/games/rooms/solo", user, Map.of("game", "CHESS")).andExpect(status(200));
        } finally {
            putJson("/api/v1/admin/app/switches/GAME_SUDOKU", sup, Map.of("enabled", true, "reason", "Sudoku puzzle fixed")).andExpect(status(200));
        }
        try {
            putJson("/api/v1/admin/app/switches/CHANNEL_CREATE", sup, Map.of("enabled", false, "reason", "Too many spam channels")).andExpect(status(200));
            postJson("/api/v1/channels", user, Map.of("name", "Spam " + UUID.randomUUID().toString().substring(0, 5))).andExpect(status(403));
            putJson("/api/v1/admin/app/switches/STATUS_POST", sup, Map.of("enabled", false, "reason", "Status storage problem")).andExpect(status(200));
            postJson("/api/v1/status", user, Map.of("contentType", "text", "ciphertext", Base64.getEncoder().encodeToString(new byte[]{1, 2}), "audience", "CONTACTS"))
                    .andExpect(status(403));
            putJson("/api/v1/admin/app/switches/GROUP_CREATE", sup, Map.of("enabled", false, "reason", "Group spam wave")).andExpect(status(200));
            postJson("/api/v1/groups", user, Map.of("name", "x")).andExpect(status(403));
        } finally {
            for (String k : new String[]{"CHANNEL_CREATE", "STATUS_POST", "GROUP_CREATE"})
                putJson("/api/v1/admin/app/switches/" + k, sup, Map.of("enabled", true, "reason", "Back to normal now")).andExpect(status(200));
        }
        postJson("/api/v1/groups", user, Map.of("name", "Works again")).andExpect(status(200));
        assertThat(jdbc.queryForObject("select count(*) from audit_event where action = 'APP_ADMIN_SWITCH_SAVED' and actor_user_id = ?", Integer.class, sup.userId())).isGreaterThanOrEqualTo(8);
    }

    @Test
    void gameBansLeaderboardAndRatingReset() throws Exception {
        Session cheat = signUp(), platform = admin(PlatformRole.PLATFORM_ADMIN);
        jdbc.update("insert into game_rating (user_id, game, rating, wins, losses, draws, streak, best_streak, level, updated_at) values (?, 'CHESS', 2900, 400, 0, 0, 400, 400, 9, ?)",
                cheat.userId(), Timestamp.from(Instant.now()));
        JsonNode lb = data(getAs("/api/v1/admin/app/games/CHESS/leaderboard", platform).andExpect(status(200)).andReturn());
        assertThat(lb.get(0).get("userId").asText()).isEqualTo(cheat.userId().toString());
        getAs("/api/v1/admin/app/games/QUIZ/leaderboard", platform).andExpect(status(400));   // retired
        postJson("/api/v1/admin/app/game-bans", platform, Map.of("userId", cheat.userId().toString(), "days", 7, "reason", "Used a chess engine")).andExpect(status(200));
        String refused = postJson("/api/v1/games/rooms/solo", cheat, Map.of("game", "CHESS")).andExpect(status(403)).andReturn().getResponse().getContentAsString();
        assertThat(refused).contains("can't play games on ExiWave until");
        postJson("/api/v1/admin/app/games/CHESS/ratings/" + cheat.userId() + "/reset", platform, why("Engine-assisted wins")).andExpect(status(200));
        assertThat(jdbc.queryForObject("select rating from game_rating where user_id = ? and game = 'CHESS'", Integer.class, cheat.userId())).isEqualTo(1000);
        assertThat(data(getAs("/api/v1/admin/app/game-bans", platform).andReturn()).toString()).contains(cheat.userId().toString());
        JsonNode stats = data(getAs("/api/v1/admin/app/games?days=7", platform).andExpect(status(200)).andReturn());
        assertThat(stats.toString()).contains("CHESS").contains("LUDO").doesNotContain("QUIZ");
        postJson("/api/v1/admin/app/game-bans/" + cheat.userId() + "/lift", platform, why("Appeal accepted G-12")).andExpect(status(200));
        postJson("/api/v1/games/rooms/solo", cheat, Map.of("game", "CHESS")).andExpect(status(200));
        postJson("/api/v1/admin/app/game-bans", platform, Map.of("userId", platform.userId().toString(), "reason", "testing myself")).andExpect(status(400));
    }

    @Test
    void reportedStatusCanBeRemovedWithoutReadingIt() throws Exception {
        Session author = signUp(), viewer = signUp(), platform = admin(PlatformRole.PLATFORM_ADMIN);
        String sid = data(postJson("/api/v1/status", author, Map.of("contentType", "text", "ciphertext", Base64.getEncoder().encodeToString("opaque".getBytes()), "audience", "CONTACTS"))
                .andExpect(status(200)).andReturn()).get("id").asText();
        postJson("/api/v1/reports", viewer, Map.of("statusId", sid, "category", "ILLEGAL")).andExpect(status(200));
        JsonNode rep = data(getAs("/api/v1/admin/app/status/reported", platform).andExpect(status(200)).andReturn());
        assertThat(rep.toString()).contains(sid).doesNotContain("opaque").doesNotContain("b3BhcXVl");
        postJson("/api/v1/admin/app/status/" + sid + "/remove", platform, why("Illegal content, report R-91")).andExpect(status(200));
        assertThat(jdbc.queryForObject("select deleted_at is not null from status_post where id = ?::uuid", Boolean.class, sid)).isTrue();
        postJson("/api/v1/admin/app/status/" + sid + "/remove", platform, why("Illegal content, report R-91")).andExpect(status(404));
    }
}
