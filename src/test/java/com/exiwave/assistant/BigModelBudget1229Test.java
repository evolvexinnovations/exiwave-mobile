package com.exiwave.assistant;

import com.exiwave.assistant.images.QuotaStore;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;

/** 29 Dec (owner: "least billing but effective, based on the question"). */
class BigModelBudget1229Test {

    @AfterEach void clear() { new BigModelBudget(new MemQuota(), Clock.systemUTC(), ZoneOffset.UTC, 5, true).close(); }

    @Test
    void casualChatInAnyLanguage_staysOnTheCheapModel() {
        for (String easy : List.of("Nuvvu ela unnav mawa?", "Tum kaise ho bhai aaj", "nee epdi irukka da machan", "India vs Australia score today",
                "how to make tea at home", "calculate 15% of 200 rupees", "my data plan expired what now", "why is the sky blue",
                "what is the business hours of SBI", "send an email to Ravi"))
            assertThat(QuestionRouter.isHard(easy)).as(easy).isFalse();
        for (String hard : List.of("explain how UPI payments work between two banks", "write a leave letter to my manager for 3 days",
                "what is the difference between a mutual fund and an FD", "solve 3x + 7 = 22 and show the working",
                "plan a 3 day itinerary for Goa with kids", "fix this python code it throws an error",
                "UPI ela work avutundo vivaramga cheppu", "GST ko vistar se samjhao please"))
            assertThat(QuestionRouter.isHard(hard)).as(hard).isTrue();
    }

    @Test
    void hardQuestions_useTheBigModelFiveTimesADay_thenTheUsualOne() {
        MemQuota q = new MemQuota();
        Clock clock = Clock.fixed(Instant.parse("2026-12-29T06:00:00Z"), ZoneOffset.UTC);
        BigModelBudget budget = new BigModelBudget(q, clock, ZoneId.of("Asia/Kolkata"), 5, true);
        Counting usual = new Counting(), big = new Counting();
        RoutingAnswerer router = new RoutingAnswerer(usual, big, null);
        UUID me = UUID.randomUUID();
        String hard = "explain how UPI payments work between two banks";
        for (int i = 0; i < 7; i++) {
            budget.open(me, hard);
            router.answer(new AssistantAnswerer.AnswerContext(hard, "en", List.of(), List.of(), null));
            budget.close();
        }
        assertThat(big.calls.get()).isEqualTo(5);
        assertThat(usual.calls.get()).isEqualTo(2);       // still answered, by the small model

        // easy questions never use a big-model turn
        budget.open(me, "hi");
        router.answer(new AssistantAnswerer.AnswerContext("hi", "en", List.of(), List.of(), null));
        budget.close();
        assertThat(q.used(me, BigModelBudget.KIND, LocalDate.of(2026, 12, 29))).isEqualTo(5);
        assertThat(usual.calls.get()).isEqualTo(3);

        // someone else has their own 5
        UUID other = UUID.randomUUID();
        budget.open(other, hard);
        router.answer(new AssistantAnswerer.AnswerContext(hard, "en", List.of(), List.of(), null));
        budget.close();
        assertThat(big.calls.get()).isEqualTo(6);
    }

    @Test
    void zeroMeansNoCap_andNoBigModelMeansNothingCounted() {
        MemQuota q = new MemQuota();
        UUID me = UUID.randomUUID();
        BigModelBudget noCap = new BigModelBudget(q, Clock.systemUTC(), ZoneOffset.UTC, 0, true);
        noCap.open(me, "explain inflation in detail");
        assertThat(BigModelBudget.allowed()).isTrue();
        noCap.close();
        BigModelBudget off = new BigModelBudget(q, Clock.systemUTC(), ZoneOffset.UTC, 5, false);
        off.open(me, "explain inflation in detail");
        off.close();
        assertThat(q.total()).isZero();
        assertThat(BigModelBudget.allowed()).as("outside a question: as before").isTrue();
    }

    static final class Counting implements AssistantAnswerer {
        final AtomicInteger calls = new AtomicInteger();
        @Override public Optional<String> answer(AnswerContext ctx) { calls.incrementAndGet(); return Optional.of("ok"); }
        @Override public boolean enabled() { return true; }
    }

    static final class MemQuota implements QuotaStore {
        final Map<String, Integer> used = new HashMap<>();
        private String k(UUID u, String kind, LocalDate d) { return u + "|" + kind + "|" + d; }
        @Override public boolean reserve(UUID u, String kind, LocalDate d, int limit) {
            int n = used.getOrDefault(k(u, kind, d), 0);
            if (n >= limit) return false;
            used.put(k(u, kind, d), n + 1);
            return true;
        }
        @Override public void refund(UUID u, String kind, LocalDate d) { used.computeIfPresent(k(u, kind, d), (x, n) -> Math.max(0, n - 1)); }
        @Override public int used(UUID u, String kind, LocalDate d) { return used.getOrDefault(k(u, kind, d), 0); }
        @Override public void delete(UUID u) { used.keySet().removeIf(x -> x.startsWith(u + "|")); }
        int total() { return used.values().stream().mapToInt(Integer::intValue).sum(); }
    }
}
