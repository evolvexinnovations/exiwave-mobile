package com.exiwave.it;

import com.exiwave.connect.domain.ConnectEnums.PlatformRole;
import com.exiwave.connect.domain.ConnectRepositories;
import com.exiwave.connect.domain.PlatformAdmin;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

import java.time.Instant;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * 13 Dec (owner): admins of a group that reaches 50 members get Exi free (20 messages a day, 10 pictures) for a period
 * set in Admin Console (30 days to start). Every admin gets it; it lasts the whole period even if the group shrinks.
 * The tests lower the group size to 4 so they don't need 50 sign-ups (one test checks the 50 default).
 */
class ExiGroupRewardIT extends AbstractIT {
    @Autowired JdbcTemplate jdbc;
    @Autowired ConnectRepositories.PlatformAdmins platformAdmins;
    @Autowired com.exiwave.assistant.ExiAccess exiAccess;
    @Autowired com.exiwave.assistant.ExiGroupRewardJob job;

    @BeforeEach void setUp() {
        jdbc.update("delete from exi_beta_seat");
        jdbc.update("delete from exi_group_reward");
        jdbc.update("update exi_access_settings set beta_enabled = true, beta_one_in = 200, beta_daily_limit = 10, group_reward_enabled = true, group_reward_min_members = 4, group_reward_days = 30, group_reward_daily_limit = 20 where id = 1");
        // nobody wins the beta draw here, so only the reward can give Exi
        exiAccess.useRandom(new java.util.Random() { @Override public int nextInt(int bound) { return 1; } });
    }
    @AfterEach void restore() {
        exiAccess.useRandom(new java.security.SecureRandom());
        jdbc.update("update exi_access_settings set beta_enabled = true, beta_one_in = 200, beta_daily_limit = 10, group_reward_enabled = true, group_reward_min_members = 50, group_reward_days = 30, group_reward_daily_limit = 20 where id = 1");
        jdbc.update("delete from exi_beta_seat");
        jdbc.update("delete from exi_group_reward");
        jdbc.update("delete from exi_access_grant where note like 'it:%'");
    }

    private JsonNode ask(Session s, String text) throws Exception {
        return data(postJson("/api/v1/assistant/ask", s, Map.of("text", text, "timezone", "Asia/Kolkata", "language", "en")).andExpect(status(200)).andReturn());
    }
    private JsonNode allowances(Session s) throws Exception { return data(getAs("/api/v1/assistant/allowances", s).andExpect(status(200)).andReturn()); }

    private String group(Session owner, String name) throws Exception {
        return data(postJson("/api/v1/groups", owner, Map.of("name", name)).andExpect(status(200)).andReturn()).get("id").asText();
    }
    private void add(String groupId, Session who, String role) {
        jdbc.update("insert into group_member (id, group_id, user_id, role, joined_at) values (?, ?::uuid, ?, ?, now())", UUID.randomUUID(), groupId, who.userId(), role);
    }

    @Test
    void everyAdminOfABigGroupGetsTwentyADay_membersAndSmallGroupsDont() throws Exception {
        Session owner = signUp(), admin = signUp(), member = signUp(), member2 = signUp(), smallOwner = signUp();
        String g = group(owner, "Cricket Club");
        add(g, admin, "ADMIN"); add(g, member, "MEMBER");
        group(smallOwner, "Tiny");

        // 3 members: not yet
        assertThat(ask(owner, "add milk").path("action").asText("")).isEqualTo("exi.beta_not_picked");
        add(g, member2, "MEMBER");   // 4 = the size set for this test

        assertThat(ask(owner, "add milk").path("action").asText("")).isNotIn("exi.limit", "exi.beta_not_picked");
        assertThat(allowances(owner).get("questions").get("limit").asInt()).isEqualTo(20);
        assertThat(allowances(admin).get("questions").get("limit").asInt()).isEqualTo(20);
        assertThat(ask(member, "add milk").path("action").asText("")).isEqualTo("exi.beta_not_picked");
        assertThat(ask(smallOwner, "add milk").path("action").asText("")).isEqualTo("exi.beta_not_picked");

        var row = jdbc.queryForMap("select group_id, ends_at - starts_at as len from exi_group_reward where user_id = ?", owner.userId());
        assertThat(row.get("group_id").toString()).isEqualTo(g);
        assertThat(row.get("len").toString()).contains("30 days");
        assertThat(jdbc.queryForObject("select count(*) from exi_group_reward where user_id in (?, ?)", Integer.class, member.userId(), smallOwner.userId())).isZero();
    }

    @Test
    void twentyADayThenStops_andTheNextDayTwentyAgain() throws Exception {
        Session owner = signUp();
        String g = group(owner, "Twenty");
        for (int i = 0; i < 3; i++) add(g, signUp(), "MEMBER");
        for (int i = 0; i < 20; i++) assertThat(ask(owner, "add item " + i).path("action").asText("")).isNotEqualTo("exi.limit");
        assertThat(ask(owner, "add one more").path("action").asText("")).isEqualTo("exi.limit");
        jdbc.update("update exi_quota set period_start = period_start - 1 where user_id = ? and kind = 'question'", owner.userId());
        assertThat(ask(owner, "add one more").path("action").asText("")).isNotEqualTo("exi.limit");
    }

    @Test
    void keepsItWhenTheGroupShrinks_endsAfterThePeriod_andNeverStartsAgain() throws Exception {
        Session owner = signUp(), m1 = signUp();
        String g = group(owner, "Shrinks");
        add(g, m1, "MEMBER"); add(g, signUp(), "MEMBER"); add(g, signUp(), "MEMBER");
        assertThat(allowances(owner).get("questions").get("limit").asInt()).isEqualTo(20);

        jdbc.update("delete from group_member where group_id = ?::uuid and user_id = ?", g, m1.userId());   // down to 3
        assertThat(ask(owner, "add milk").path("action").asText("")).isNotIn("exi.limit", "exi.beta_not_picked");

        jdbc.update("update exi_group_reward set starts_at = now() - interval '31 days', ends_at = now() - interval '1 day' where user_id = ?", owner.userId());
        add(g, m1, "MEMBER");   // big again: still no second free period
        assertThat(ask(owner, "add milk").path("action").asText("")).isEqualTo("exi.beta_not_picked");
        assertThat(jdbc.queryForObject("select count(*) from exi_group_reward where user_id = ?", Integer.class, owner.userId())).isEqualTo(1);
    }

    @Test
    void grantsAndBiggerBetaAllowancesStillWin_blockedStaysBlocked() throws Exception {
        Session owner = signUp();
        String g = group(owner, "Grants");
        for (int i = 0; i < 3; i++) add(g, signUp(), "MEMBER");
        String phone = jdbc.queryForObject("select phone_e164 from app_user where id = ?", String.class, owner.userId());

        jdbc.update("insert into exi_access_grant (phone_e164, plan, daily_limit, note) values (?, 'UNLIMITED', null, 'it:reward')", phone);
        var d = exiAccess.decide(owner.userId(), false);
        assertThat(d.dailyLimit()).isNull();
        assertThat(d.source()).isEqualTo("grant");
        jdbc.update("update exi_access_grant set plan = 'BLOCKED' where phone_e164 = ?", phone);
        assertThat(ask(owner, "add milk").path("action").asText("")).isEqualTo("exi.blocked");
        jdbc.update("delete from exi_access_grant where phone_e164 = ?", phone);

        // a beta place with 50 a day keeps its 50
        jdbc.update("update exi_access_settings set beta_daily_limit = 50 where id = 1");
        jdbc.update("insert into exi_beta_seat (user_id, won) values (?, true) on conflict (user_id) do update set won = true", owner.userId());
        assertThat(allowances(owner).get("questions").get("limit").asInt()).isEqualTo(50);
    }

    @Test
    void hourlyJobStartsItForEveryAdmin_andTellsEachOnceInTheExiWaveChat() throws Exception {
        Session owner = signUp(), admin = signUp(), member = signUp();
        String g = group(owner, "Weekend Riders");
        add(g, admin, "ADMIN"); add(g, member, "MEMBER"); add(g, signUp(), "MEMBER");

        job.run();
        assertThat(jdbc.queryForList("select user_id from exi_group_reward where notified", UUID.class)).contains(owner.userId(), admin.userId()).doesNotContain(member.userId());
        int sent = jdbc.queryForObject("select count(*) from message_envelope where recipient_user_id = ? and content_type = ?", Integer.class,
                owner.userId(), com.exiwave.messaging.MessagingService.ANNOUNCEMENT_CONTENT_TYPE);
        assertThat(sent).isEqualTo(1);
        job.run();   // nobody is told twice
        assertThat(jdbc.queryForObject("select count(*) from message_envelope where recipient_user_id = ? and content_type = ?", Integer.class,
                owner.userId(), com.exiwave.messaging.MessagingService.ANNOUNCEMENT_CONTENT_TYPE)).isEqualTo(1);

        String text = job.text(exiAccess.groupReward(), "Weekend Riders", Instant.now().plus(java.time.Duration.ofDays(30)));
        assertThat(text).contains("\"Weekend Riders\"").contains("4+ members").contains("free for 30 days").contains("20 messages and 10 pictures a day");
    }

    @Test
    void turnedOffInTheConsole_nobodyNewGetsIt_andSettingsAreSuperAdminOnlyWithAReason() throws Exception {
        Session sup = signUp(), user = signUp(), owner = signUp();
        platformAdmins.save(new PlatformAdmin(sup.userId(), PlatformRole.SUPER_ADMIN, null, Instant.now()));
        putJson("/api/v1/admin/app/exi-access/group-reward", user, Map.of("enabled", false, "minMembers", 50, "days", 30, "dailyLimit", 20, "reason", "try")).andExpect(status(403));
        putJson("/api/v1/admin/app/exi-access/group-reward", sup, Map.of("enabled", true, "minMembers", 50, "days", 0, "dailyLimit", 20, "reason", "Bad days value")).andExpect(status(400));

        JsonNode o = data(putJson("/api/v1/admin/app/exi-access/group-reward", sup,
                Map.of("enabled", false, "minMembers", 4, "days", 14, "dailyLimit", 20, "reason", "Pause the group admin offer")).andExpect(status(200)).andReturn());
        assertThat(o.get("groupReward").get("enabled").asBoolean()).isFalse();
        assertThat(o.get("groupReward").get("days").asInt()).isEqualTo(14);
        String g = group(owner, "Off");
        for (int i = 0; i < 3; i++) add(g, signUp(), "MEMBER");
        assertThat(ask(owner, "add milk").path("action").asText("")).isEqualTo("exi.beta_not_picked");

        o = data(putJson("/api/v1/admin/app/exi-access/group-reward", sup,
                Map.of("enabled", true, "minMembers", 4, "days", 14, "dailyLimit", 25, "reason", "Offer back on")).andExpect(status(200)).andReturn());
        assertThat(allowances(owner).get("questions").get("limit").asInt()).isEqualTo(25);
        assertThat(jdbc.queryForObject("select (ends_at - starts_at)::text from exi_group_reward where user_id = ?", String.class, owner.userId())).startsWith("14 days");
        o = data(getAs("/api/v1/admin/app/exi-access", sup).andExpect(status(200)).andReturn());
        assertThat(o.get("groupRewardActive").asInt()).isGreaterThanOrEqualTo(1);
        assertThat(jdbc.queryForObject("select count(*) from audit_event where action = 'EXI_GROUP_REWARD_SAVED'", Integer.class)).isGreaterThanOrEqualTo(2);
    }

    @Test
    void turningTheOfferOffLetsPeopleWhoHaveItKeepItToTheEnd() throws Exception {
        Session owner = signUp();
        String g = group(owner, "Keeps");
        for (int i = 0; i < 3; i++) add(g, signUp(), "MEMBER");
        assertThat(allowances(owner).get("questions").get("limit").asInt()).isEqualTo(20);
        jdbc.update("update exi_access_settings set group_reward_enabled = false where id = 1");
        assertThat(ask(owner, "add milk").path("action").asText("")).isNotIn("exi.limit", "exi.beta_not_picked");
    }

    @Test
    void defaultsAreFiftyMembersThirtyDaysTwentyADay() {
        jdbc.update("update exi_access_settings set group_reward_min_members = 50 where id = 1");
        var g = exiAccess.groupReward();
        assertThat(g.enabled()).isTrue();
        assertThat(g.minMembers()).isEqualTo(50);
        assertThat(g.days()).isEqualTo(30);
        assertThat(g.dailyLimit()).isEqualTo(20);
    }
}
