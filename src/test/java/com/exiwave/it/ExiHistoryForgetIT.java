package com.exiwave.it;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * 12 Dec (owner): Exi Assistant "Clear this prompt" removes only that question + answer, "Clear chat" removes only the
 * exchanges of that conversation - from the server's history copy too. Another user's turns and untagged older turns stay.
 */
class ExiHistoryForgetIT extends AbstractIT {
    @Autowired JdbcTemplate jdbc;

    private void ask(Session s, String text, UUID exchange) throws Exception {
        postJson("/api/v1/assistant/ask", s, Map.of("text", text, "timezone", "Asia/Kolkata", "exchangeId", exchange.toString())).andExpect(status(200));
    }

    private int turns(Session s, UUID exchange) {
        Integer n = exchange == null
                ? jdbc.queryForObject("select count(*) from assistant_turn where user_id = ? and exchange_id is null", Integer.class, s.userId())
                : jdbc.queryForObject("select count(*) from assistant_turn where user_id = ? and exchange_id = ?", Integer.class, s.userId(), exchange);
        return n == null ? 0 : n;
    }

    @Test
    void clearPromptRemovesOnlyThatExchange_clearChatOnlyItsOwn() throws Exception {
        Session me = signUp(), other = signUp();
        for (Session s : List.of(me, other)) putJson("/api/v1/memory/setting", s, Map.of("enabled", true)).andExpect(status(200));
        UUID a = UUID.randomUUID(), b = UUID.randomUUID(), c = UUID.randomUUID();
        ask(me, "add milk to my shopping list", a);
        ask(me, "add bread to my shopping list", b);
        ask(me, "add eggs to my shopping list", c);
        postJson("/api/v1/assistant/ask", me, Map.of("text", "add rice to my shopping list", "timezone", "Asia/Kolkata")).andExpect(status(200)); // an older app: no id
        ask(other, "add tea to my shopping list", b);                                 // same id, someone else
        assertThat(turns(me, b)).isEqualTo(2);

        // Clear this prompt (b): its question and answer go; a, c, the untagged turn and the other user's b stay.
        assertThat(data(postJson("/api/v1/assistant/history/forget", me, Map.of("exchangeIds", List.of(b))).andExpect(status(200)).andReturn()).get("deleted").asInt()).isEqualTo(2);
        assertThat(turns(me, b)).isZero();
        assertThat(turns(me, a)).isEqualTo(2);
        assertThat(turns(me, c)).isEqualTo(2);
        assertThat(turns(me, null)).isEqualTo(2);
        assertThat(turns(other, b)).isEqualTo(2);

        // Clear chat (a, c): only those.
        assertThat(data(postJson("/api/v1/assistant/history/forget", me, Map.of("exchangeIds", List.of(a, c))).andExpect(status(200)).andReturn()).get("deleted").asInt()).isEqualTo(4);
        assertThat(turns(me, null)).isEqualTo(2);
        assertThat(turns(other, b)).isEqualTo(2);

        // Clearing again is harmless; an empty list is refused.
        assertThat(data(postJson("/api/v1/assistant/history/forget", me, Map.of("exchangeIds", List.of(a))).andExpect(status(200)).andReturn()).get("deleted").asInt()).isZero();
        postJson("/api/v1/assistant/history/forget", me, Map.of("exchangeIds", List.of())).andExpect(status(400));
        postJson("/api/v1/assistant/history/forget", me, Map.of("exchangeIds", List.of("not-a-uuid"))).andExpect(status(400));
    }
}
