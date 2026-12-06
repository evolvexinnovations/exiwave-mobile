package com.exiwave.it;

import com.exiwave.assistant.images.JdbcQuotaStore;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

import java.time.LocalDate;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** Exi images on a real database: the V73 allowance table (pictures + questions), the quota endpoint, and the polite answer when images are off. */
class ExiImagesIT extends AbstractIT {
    @Autowired JdbcTemplate jdbc;

    // These check the server-wide default allowance (20 a day); AbstractIT keeps the 6 Dec Exi beta off for them.

    @Test
    void allowanceIsAtomicPerAccountAndPeriod() {
        JdbcQuotaStore q = new JdbcQuotaStore(jdbc);
        UUID u = UUID.randomUUID();
        LocalDate d2 = LocalDate.of(2026, 12, 2);
        for (int i = 0; i < 10; i++) assertThat(q.reserve(u, "image", d2, 10)).isTrue();
        assertThat(q.reserve(u, "image", d2, 10)).isFalse();
        assertThat(q.used(u, "image", d2)).isEqualTo(10);
        // Questions are a separate allowance for the same account.
        assertThat(q.reserve(u, "question", d2, 20)).isTrue();
        assertThat(q.used(u, "question", d2)).isEqualTo(1);
        q.refund(u, "image", d2);
        assertThat(q.used(u, "image", d2)).isEqualTo(9);
        assertThat(q.reserve(u, "image", d2, 10)).isTrue();
        // The next day starts from zero in the same row.
        LocalDate d3 = LocalDate.of(2026, 12, 3);
        assertThat(q.used(u, "image", d3)).isZero();
        assertThat(q.reserve(u, "image", d3, 10)).isTrue();
        assertThat(q.used(u, "image", d3)).isEqualTo(1);
        q.delete(u);
        assertThat(q.used(u, "image", d3)).isZero();
        assertThat(q.used(u, "question", d2)).isZero();
        // Only counts are stored: no prompt, question or image column.
        assertThat(jdbc.queryForList("select column_name from information_schema.columns where table_name = 'exi_quota'", String.class))
                .containsExactlyInAnyOrder("user_id", "kind", "used", "period_start", "updated_at");
    }

    @Test
    void quotaEndpointAndPoliteAnswerWhenImagesAreOff() throws Exception {
        Session me = signUp();
        JsonNode quota = data(getAs("/api/v1/assistant/images/quota", me).andExpect(status(200)).andReturn());
        assertThat(quota.get("enabled").asBoolean()).isFalse();
        JsonNode allowances = data(getAs("/api/v1/assistant/allowances", me).andExpect(status(200)).andReturn());
        assertThat(allowances.get("questions").get("limit").asInt()).isEqualTo(20);
        JsonNode r = data(postJson("/api/v1/assistant/ask", me, Map.of("text", "draw a picture of a cat on the moon", "timezone", "Asia/Kolkata", "language", "en"))
                .andExpect(status(200)).andReturn());
        assertThat(r.get("status").asText()).isEqualTo("UNSUPPORTED");
        assertThat(r.get("action").asText()).isEqualTo("image.generate");
        String msg = r.get("message").asText();
        assertThat(msg).startsWith("Sorry").contains("1. Open ChatGPT").contains("a cat on the moon");
    }

    @Test
    void longQuestionsAreAccepted() throws Exception {
        Session me = signUp();
        String q = "Explain this: " + "x".repeat(3000);
        postJson("/api/v1/assistant/ask", me, Map.of("text", q, "timezone", "Asia/Kolkata")).andExpect(status(200));
    }

    @Test
    void questionsStopAtTheDailyAllowanceWithAPoliteAnswer() throws Exception {
        Session me = signUp();
        JsonNode last = null;
        for (int i = 0; i < 21; i++) {
            last = data(postJson("/api/v1/assistant/ask", me, Map.of("text", "add milk " + i, "timezone", "Asia/Kolkata", "language", "en")).andExpect(status(200)).andReturn());
        }
        assertThat(last.get("action").asText()).isEqualTo("exi.limit");
        assertThat(last.get("message").asText()).contains("all 20 of today's Exi questions").contains("1. Open ChatGPT");
        JsonNode allowances = data(getAs("/api/v1/assistant/allowances", me).andExpect(status(200)).andReturn());
        assertThat(allowances.get("questions").get("remaining").asInt()).isZero();
    }
}
