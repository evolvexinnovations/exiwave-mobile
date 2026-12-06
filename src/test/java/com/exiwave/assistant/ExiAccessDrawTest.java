package com.exiwave.assistant;

import org.junit.jupiter.api.Test;

import java.util.Random;

import static org.assertj.core.api.Assertions.assertThat;

/** 6 Dec: "out of 10,000 users, randomly 1 in 200 get Exi" — about 50, never everyone, never no one. */
class ExiAccessDrawTest {
    @Test
    void aboutOneInTwoHundred() {
        ExiAccess a = new ExiAccess(null, 20);
        for (long seed = 1; seed <= 20; seed++) {
            a.useRandom(new Random(seed));
            int picked = 0;
            for (int i = 0; i < 10_000; i++) if (a.draw(200)) picked++;
            assertThat(picked).as("seed " + seed).isBetween(25, 80);   // expected 50; ±4 standard deviations
        }
        a.useRandom(new Random(7));
        int all = 0;
        for (int i = 0; i < 1000; i++) if (a.draw(1)) all++;
        assertThat(all).isEqualTo(1000);   // 1 in 1 = everyone
    }
}
