package com.exiwave.it;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * 30 Dec (owner): Exi is shown only to the people picked at random (about 1 in 200) and the owner's numbers, only on the
 * phone — never on ExiWave Web. The app learns it from /assistant/allowances ("available"), which makes the draw.
 */
class ExiShownOnlyToPicked1230IT extends AbstractIT {
    @Autowired JdbcTemplate jdbc;
    @Autowired com.exiwave.assistant.ExiAccess exiAccess;

    @BeforeEach void clean() {
        jdbc.update("delete from exi_beta_seat");
        jdbc.update("update exi_access_settings set beta_enabled = true, beta_one_in = 200, beta_daily_limit = 10 where id = 1");
    }
    @AfterEach void restore() {
        exiAccess.useRandom(new java.security.SecureRandom());
        jdbc.update("delete from exi_beta_seat");
        jdbc.update("delete from exi_access_grant where note like 'it:%'");
    }
    private void drawWill(boolean pick) { exiAccess.useRandom(new java.util.Random() { @Override public int nextInt(int bound) { return pick ? 0 : 1; } }); }
    private JsonNode allowances(Session s) throws Exception { return data(getAs("/api/v1/assistant/allowances", s).andExpect(status(200)).andReturn()); }

    @Test
    void notPicked_noExi_andTheDrawIsMadeOnce() throws Exception {
        drawWill(false);
        Session s = signUp();
        assertThat(allowances(s).get("available").asBoolean()).isFalse();
        assertThat(jdbc.queryForObject("select won from exi_beta_seat where user_id = ?", Boolean.class, s.userId())).isFalse();
        drawWill(true);   // asking again doesn't draw again
        assertThat(allowances(s).get("available").asBoolean()).isFalse();
    }

    @Test
    void picked_hasExiOnThePhone_butNeverOnTheWeb() throws Exception {
        drawWill(true);
        Session phone = signUp();
        JsonNode a = allowances(phone);
        assertThat(a.get("available").asBoolean()).isTrue();
        assertThat(a.get("questions").get("limit").asInt()).isEqualTo(10);
        Session web = signIn(phone.phone(), null, "WEB");
        assertThat(allowances(web).get("available").asBoolean()).isFalse();
        JsonNode r = data(postJson("/api/v1/assistant/ask", web, Map.of("text", "hello", "timezone", "Asia/Kolkata", "language", "en")).andExpect(status(200)).andReturn());
        assertThat(r.get("action").asText()).isEqualTo("exi.blocked");
    }

    @Test
    void ownerNumber_hasExi_withoutTheDraw() throws Exception {
        drawWill(false);
        Session s = signUp();
        String phone = jdbc.queryForObject("select phone_e164 from app_user where id = ?", String.class, s.userId());
        jdbc.update("insert into exi_access_grant (phone_e164, plan, daily_limit, note) values (?, 'UNLIMITED', null, 'it: owner')", phone);
        assertThat(allowances(s).get("available").asBoolean()).isTrue();
        assertThat(jdbc.queryForObject("select count(*) from exi_beta_seat where user_id = ?", Integer.class, s.userId())).isZero();
    }
}
