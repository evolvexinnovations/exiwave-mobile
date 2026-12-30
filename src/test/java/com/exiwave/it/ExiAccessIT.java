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
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * 6 Dec (owner): Exi beta — about 1 in 200 people, drawn at random, get Exi with 10 prompts a day; +91 6281197586
 * complete access; +91 9392373284 10 a day. Every Exi request counts (lists, music, alarms…), and the count resets daily.
 */
class ExiAccessIT extends AbstractIT {
    @Autowired JdbcTemplate jdbc;
    @Autowired ConnectRepositories.PlatformAdmins platformAdmins;
    @Autowired com.exiwave.assistant.ExiAccess exiAccess;

    @BeforeEach void clean() {
        jdbc.update("delete from exi_beta_seat");
        jdbc.update("update exi_access_settings set beta_enabled = true, beta_one_in = 200, beta_daily_limit = 10 where id = 1");
    }
    @AfterEach void restore() {
        exiAccess.useRandom(new java.security.SecureRandom());
        jdbc.update("update exi_access_settings set beta_enabled = true, beta_one_in = 200, beta_daily_limit = 10 where id = 1");
        jdbc.update("delete from exi_beta_seat");
        jdbc.update("delete from exi_access_grant where note like 'it:%'");
    }

    private JsonNode ask(Session s, String text) throws Exception {
        return data(postJson("/api/v1/assistant/ask", s, Map.of("text", text, "timezone", "Asia/Kolkata", "language", "en")).andExpect(status(200)).andReturn());
    }
    private String phoneOf(Session s) { return jdbc.queryForObject("select phone_e164 from app_user where id = ?", String.class, s.userId()); }

    @Test
    void ownersNumbersAreSeeded() {
        assertThat(jdbc.queryForList("select phone_e164, plan, daily_limit from exi_access_grant where note not like 'it:%' order by phone_e164"))
                .extracting(m -> m.get("phone_e164") + " " + m.get("plan") + " " + m.get("daily_limit"))
                .contains("+916281197586 UNLIMITED null", "+916302533237 UNLIMITED null", "+916281597586 UNLIMITED null", "+919392373284 UNLIMITED null");   // 30 Dec: V114
        assertThat(jdbc.queryForMap("select beta_enabled, beta_one_in, beta_daily_limit from exi_access_settings where id = 1"))
                .containsEntry("beta_enabled", true).containsEntry("beta_one_in", 200).containsEntry("beta_daily_limit", 10);
    }

    /** A "random" draw the test controls: picks when the next number is 0. */
    private void drawWill(boolean pick) { exiAccess.useRandom(new java.util.Random() { @Override public int nextInt(int bound) { return pick ? 0 : 1; } }); }

    @Test
    void betaGivesTenPromptsADay_everyKindOfRequestCounts() throws Exception {
        drawWill(true);
        Session me = signUp();
        String[] kinds = {"add milk to my shopping list", "play Naatu Naatu on YouTube", "remind me at 6 to call Ravi", "wake me at 6:30",
                "add buy bread to my todo", "play some music", "what is the capital of India", "add eggs", "add rice", "add sugar"};
        for (String k : kinds) assertThat(ask(me, k).path("action").asText("")).isNotIn("exi.limit", "exi.beta_not_picked");
        JsonNode eleventh = ask(me, "add salt");
        assertThat(eleventh.path("action").asText("")).isEqualTo("exi.limit");
        assertThat(eleventh.get("message").asText()).contains("all 10 of today's Exi questions");
        JsonNode a = data(getAs("/api/v1/assistant/allowances", me).andExpect(status(200)).andReturn());
        assertThat(a.get("questions").get("limit").asInt()).isEqualTo(10);
        assertThat(a.get("questions").get("remaining").asInt()).isZero();
        // tomorrow (the counter's day moves back one day): 10 again
        jdbc.update("update exi_quota set period_start = period_start - 1 where user_id = ? and kind = 'question'", me.userId());
        assertThat(ask(me, "add salt").path("action").asText("")).isNotEqualTo("exi.limit");
    }

    @Test
    void randomDraw_onceForGood_pickedGetExi_othersAreTold_newOddsRedrawOnlyThoseNotPicked() throws Exception {
        Session lucky = signUp(), unlucky = signUp();
        drawWill(true);
        assertThat(ask(lucky, "add milk").path("action").asText("")).isNotEqualTo("exi.beta_not_picked");
        drawWill(false);
        JsonNode no = ask(unlucky, "add milk");
        assertThat(no.path("action").asText("")).isEqualTo("exi.beta_not_picked");
        assertThat(no.get("message").asText()).contains("picked at random").contains("You weren't picked");
        // drawn once and kept: the draw going the other way later changes nothing for either of them
        drawWill(true);
        assertThat(ask(unlucky, "add bread").path("action").asText("")).isEqualTo("exi.beta_not_picked");
        drawWill(false);
        assertThat(ask(lucky, "add bread").path("action").asText("")).isNotEqualTo("exi.beta_not_picked");
        JsonNode te = data(postJson("/api/v1/assistant/ask", unlucky, Map.of("text", "hi", "timezone", "Asia/Kolkata", "language", "te")).andExpect(status(200)).andReturn());
        assertThat(te.get("message").asText()).contains("బీటా");
        // the admin changes the odds: only the people who weren't picked are drawn again; picked people keep Exi
        Session sup = signUp();
        platformAdmins.save(new PlatformAdmin(sup.userId(), PlatformRole.SUPER_ADMIN, null, Instant.now()));
        putJson("/api/v1/admin/app/exi-access/settings", sup, Map.of("betaEnabled", true, "betaOneIn", 50, "betaDailyLimit", 10, "reason", "More people in the Exi beta")).andExpect(status(200));
        drawWill(true);
        assertThat(ask(unlucky, "add bread").path("action").asText("")).isNotEqualTo("exi.beta_not_picked");
        drawWill(false);
        assertThat(ask(lucky, "add eggs").path("action").asText("")).isNotEqualTo("exi.beta_not_picked");
        // beta off → everyone back on the server default
        Session later = signUp();
        jdbc.update("update exi_access_settings set beta_enabled = false where id = 1");
        assertThat(ask(later, "add milk").path("action").asText("")).isNotEqualTo("exi.beta_not_picked");
    }

    @Test
    void completeAccessHasNoLimitAndTakesNoPlace_limitedGrantUsesItsOwnLimit() throws Exception {
        drawWill(false);   // nobody else would be picked
        Session full = signUp(), ten = signUp(), blocked = signUp();
        jdbc.update("insert into exi_access_grant (phone_e164, plan, daily_limit, note) values (?, 'UNLIMITED', null, 'it:full')", phoneOf(full));
        jdbc.update("insert into exi_access_grant (phone_e164, plan, daily_limit, note) values (?, 'LIMITED', 3, 'it:three')", phoneOf(ten));
        jdbc.update("insert into exi_access_grant (phone_e164, plan, daily_limit, note) values (?, 'BLOCKED', null, 'it:blocked')", phoneOf(blocked));
        for (int i = 0; i < 25; i++) assertThat(ask(full, "add item " + i).path("action").asText("")).isNotIn("exi.limit", "exi.beta_not_picked");
        for (int i = 0; i < 3; i++) assertThat(ask(ten, "add item " + i).path("action").asText("")).isNotIn("exi.limit", "exi.beta_not_picked");
        assertThat(ask(ten, "add one more").path("action").asText("")).isEqualTo("exi.limit");
        assertThat(ask(blocked, "add milk").path("action").asText("")).isEqualTo("exi.blocked");
        assertThat(jdbc.queryForObject("select count(*) from exi_beta_seat", Integer.class)).isZero();
    }

    @Test
    void manyRequestsAtOnceFromOnePerson_drawnOnlyOnce() throws Exception {
        Session me = signUp();
        java.util.concurrent.atomic.AtomicInteger n = new java.util.concurrent.atomic.AtomicInteger();
        exiAccess.useRandom(new java.util.Random() { @Override public int nextInt(int bound) { return n.getAndIncrement() % 2; } });   // alternates pick / no pick
        ExecutorService pool = Executors.newFixedThreadPool(8);
        CountDownLatch go = new CountDownLatch(1);
        List<Future<String>> res = new ArrayList<>();
        for (int i = 0; i < 8; i++) { int k = i; res.add(pool.submit((Callable<String>) () -> { go.await(); return ask(me, "add item " + k).path("action").asText(""); })); }
        go.countDown();
        java.util.Set<Boolean> outcomes = new java.util.HashSet<>();
        for (Future<String> f : res) outcomes.add("exi.beta_not_picked".equals(f.get()));
        pool.shutdown();
        assertThat(outcomes).hasSize(1);   // every request got the same answer
        assertThat(jdbc.queryForObject("select count(*) from exi_beta_seat where user_id = ?", Integer.class, me.userId())).isEqualTo(1);
    }

    @Test
    void adminScreenIsSuperAdminOnly_andChangesAreAudited() throws Exception {
        Session user = signUp(), sup = signUp();
        platformAdmins.save(new PlatformAdmin(sup.userId(), PlatformRole.SUPER_ADMIN, null, Instant.now()));
        getAs("/api/v1/admin/app/exi-access", user).andExpect(status(403));
        putJson("/api/v1/admin/app/exi-access/grants", user, Map.of("phoneNumber", "+919876543210", "plan", "UNLIMITED", "reason", "try")).andExpect(status(403));

        JsonNode o = data(getAs("/api/v1/admin/app/exi-access", sup).andExpect(status(200)).andReturn());
        assertThat(o.get("settings").get("betaOneIn").asInt()).isEqualTo(200);
        o = data(putJson("/api/v1/admin/app/exi-access/grants", sup, Map.of("phoneNumber", "+91 98765 43210", "plan", "limited", "dailyLimit", 5, "note", "it:admin", "reason", "Beta tester for Exi")).andExpect(status(200)).andReturn());
        assertThat(o.get("grants").toString()).contains("+919876543210").contains("LIMITED");
        putJson("/api/v1/admin/app/exi-access/grants", sup, Map.of("phoneNumber", "+919876543211", "plan", "LIMITED", "note", "it:bad", "reason", "x")).andExpect(status(400));
        o = data(putJson("/api/v1/admin/app/exi-access/settings", sup, Map.of("betaEnabled", true, "betaOneIn", 100, "betaDailyLimit", 15, "reason", "More testers for Exi beta")).andExpect(status(200)).andReturn());
        assertThat(o.get("settings").get("betaOneIn").asInt()).isEqualTo(100);
        postJson("/api/v1/admin/app/exi-access/grants/remove", sup, Map.of("phoneNumber", "+919876543210", "reason", "Tester finished beta")).andExpect(status(200));
        assertThat(jdbc.queryForObject("select count(*) from exi_access_grant where phone_e164 = '+919876543210'", Integer.class)).isZero();
        assertThat(jdbc.queryForObject("select count(*) from audit_event where actor_user_id = ? and action like 'EXI_ACCESS_%'", Integer.class, sup.userId())).isGreaterThanOrEqualTo(3);
    }

    @Test
    void superAdminSeesWhoHasExi_removesAndGivesAccess_newOddsNeverUndoIt() throws Exception {
        Session sup = signUp();
        platformAdmins.save(new PlatformAdmin(sup.userId(), PlatformRole.SUPER_ADMIN, null, Instant.now()));
        Session asha = signUp(), bala = signUp();
        jdbc.update("update app_user set display_name = 'Asha Beta' where id = ?", asha.userId());
        jdbc.update("update app_user set display_name = 'Bala Beta' where id = ?", bala.userId());
        drawWill(true);
        ask(asha, "add milk"); ask(asha, "add bread");
        drawWill(false);
        ask(bala, "add milk");

        // the list: picked people with masked numbers and today's prompts; not picked separately
        JsonNode picked = data(getAs("/api/v1/admin/app/exi-access/people?filter=picked", sup).andExpect(status(200)).andReturn());
        assertThat(picked.get("rows").toString()).contains("Asha Beta").doesNotContain("Bala Beta").doesNotContain(phoneOf(asha));
        JsonNode row = picked.get("rows").get(0);
        assertThat(row.get("phoneLast4").asText()).isEqualTo(phoneOf(asha).substring(phoneOf(asha).length() - 4));
        assertThat(row.get("usedToday").asInt()).isEqualTo(2);
        assertThat(data(getAs("/api/v1/admin/app/exi-access/people?filter=not_picked", sup).andExpect(status(200)).andReturn()).get("rows").toString()).contains("Bala Beta");
        // search by name and by full phone number
        assertThat(data(getAs("/api/v1/admin/app/exi-access/people?filter=all&q=asha", sup).andReturn()).get("rows").size()).isEqualTo(1);
        String phone = phoneOf(bala);
        assertThat(data(getAs("/api/v1/admin/app/exi-access/people?filter=all&q=" + phone.substring(3), sup).andReturn()).get("rows").toString()).contains("Bala Beta");

        // remove Asha's access: she is told Exi isn't available; ordinary users can't do this; a short reason is refused
        postJson("/api/v1/admin/app/exi-access/people/" + asha.userId() + "/remove", bala, Map.of("reason", "Trying to remove her")).andExpect(status(403));
        postJson("/api/v1/admin/app/exi-access/people/" + asha.userId() + "/remove", sup, Map.of("reason", "short")).andExpect(status(400));
        JsonNode o = data(postJson("/api/v1/admin/app/exi-access/people/" + asha.userId() + "/remove", sup, Map.of("reason", "Misused Exi during the beta")).andExpect(status(200)).andReturn());
        assertThat(o.get("removed").asInt()).isEqualTo(1);
        JsonNode r = ask(asha, "add eggs");
        assertThat(r.path("action").asText("")).isEqualTo("exi.beta_removed");
        assertThat(r.get("message").asText()).isEqualTo("Exi isn't available for this account.");
        assertThat(data(getAs("/api/v1/admin/app/exi-access/people?filter=removed", sup).andReturn()).get("rows").toString()).contains("Asha Beta");

        // give Bala access by hand
        postJson("/api/v1/admin/app/exi-access/people/" + bala.userId() + "/give", sup, Map.of("reason", "Tester for the Exi beta")).andExpect(status(200));
        assertThat(ask(bala, "add eggs").path("action").asText("")).isNotIn("exi.beta_not_picked", "exi.beta_removed");

        // new odds re-draw only people nobody decided about: Asha stays removed, Bala keeps Exi
        putJson("/api/v1/admin/app/exi-access/settings", sup, Map.of("betaEnabled", true, "betaOneIn", 2, "betaDailyLimit", 10, "reason", "Open the Exi beta wider")).andExpect(status(200));
        drawWill(true);
        assertThat(ask(asha, "add tea").path("action").asText("")).isEqualTo("exi.beta_removed");
        drawWill(false);
        assertThat(ask(bala, "add tea").path("action").asText("")).isNotIn("exi.beta_not_picked", "exi.beta_removed");

        assertThat(jdbc.queryForObject("select count(*) from audit_event where actor_user_id = ? and action in ('EXI_ACCESS_REMOVED', 'EXI_ACCESS_GIVEN')", Integer.class, sup.userId())).isEqualTo(2);
        postJson("/api/v1/admin/app/exi-access/people/" + UUID.randomUUID() + "/remove", sup, Map.of("reason", "Nobody with this id")).andExpect(status(404));
    }
}
