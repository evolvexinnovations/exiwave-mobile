package com.exiwave.it;

import com.exiwave.assistant.AssistantService;
import com.exiwave.common.ratelimit.RateLimiter;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

import java.time.Duration;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * 28 Dec (owner's AI spec: no duplicate paid calls, no way round the 20 a day): while a question is still being
 * answered, the same question again is refused politely and doesn't use a daily question; once answered, it can be
 * asked again.
 */
class ExiDuplicateIT extends AbstractIT {
    @Autowired RateLimiter rateLimiter;

    private int used(Session s) throws Exception {
        return data(getAs("/api/v1/assistant/allowances", s).andReturn()).get("questions").get("used").asInt();
    }

    @Test
    void sameQuestionWhileTheFirstIsBeingAnswered_isNotAskedTwice() throws Exception {
        Session a = signUp();
        String text = "add milk to my shopping list";
        int before = used(a);

        // the first copy is "being answered" (holding the lock, as handle() does until it has answered)
        String lock = "exi:same:" + a.userId() + ":" + AssistantService.sameKey(text);
        assertThat(rateLimiter.tryAcquire(lock, 1, Duration.ofSeconds(90))).isTrue();
        JsonNode dup = data(postJson("/api/v1/assistant/ask", a, Map.of("text", "Add milk  to my shopping list")).andExpect(status(200)).andReturn());
        assertThat(dup.path("action").asText()).isEqualTo("exi.duplicate");
        assertThat(used(a)).isEqualTo(before);   // no daily question used

        // answered → released → asking again works, twice in a row
        rateLimiter.release(lock);
        JsonNode ok1 = data(postJson("/api/v1/assistant/ask", a, Map.of("text", text)).andExpect(status(200)).andReturn());
        JsonNode ok2 = data(postJson("/api/v1/assistant/ask", a, Map.of("text", text)).andExpect(status(200)).andReturn());
        assertThat(ok1.path("action").asText()).isNotEqualTo("exi.duplicate");
        assertThat(ok2.path("action").asText()).isNotEqualTo("exi.duplicate");
        assertThat(used(a)).isEqualTo(before + 2);   // real questions still count
    }
}
