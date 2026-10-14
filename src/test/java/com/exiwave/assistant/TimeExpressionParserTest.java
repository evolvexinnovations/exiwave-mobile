package com.exiwave.assistant;

import org.junit.jupiter.api.Test;

import java.time.*;

import static org.assertj.core.api.Assertions.assertThat;

class TimeExpressionParserTest {
    private static final ZoneId IST = ZoneId.of("Asia/Kolkata");
    private static final Instant NOW = ZonedDateTime.of(2026, 10, 14, 10, 13, 0, 0, IST).toInstant();

    private static Instant ist(int y, int mo, int d, int h, int mi) {
        return ZonedDateTime.of(y, mo, d, h, mi, 0, 0, IST).toInstant();
    }

    @Test
    void relativeDurationsPerUnit() {
        assertThat(TimeExpressionParser.parse("in 30 minutes", IST, NOW)).contains(NOW.plusSeconds(1800));
        assertThat(TimeExpressionParser.parse("in 1 min", IST, NOW)).contains(NOW.plusSeconds(60));
        assertThat(TimeExpressionParser.parse("in 2 hours", IST, NOW)).contains(NOW.plusSeconds(7200));
        assertThat(TimeExpressionParser.parse("in 5 hrs", IST, NOW)).contains(NOW.plusSeconds(18000));
        assertThat(TimeExpressionParser.parse("in 3 days", IST, NOW)).contains(NOW.plus(Duration.ofDays(3)));
    }

    @Test
    void absoluteTodayOrTomorrow() {
        assertThat(TimeExpressionParser.parse("at 6 pm", IST, NOW)).contains(ist(2026, 10, 14, 18, 0));   // future today
        assertThat(TimeExpressionParser.parse("at 9", IST, NOW)).contains(ist(2026, 10, 15, 9, 0));        // already past 9 → tomorrow
        assertThat(TimeExpressionParser.parse("at 11 pm", IST, NOW)).contains(ist(2026, 10, 14, 23, 0));   // 23:00 still today
        assertThat(TimeExpressionParser.parse("tomorrow at 9:30", IST, NOW)).contains(ist(2026, 10, 15, 9, 30));
        assertThat(TimeExpressionParser.parse("at 12 am", IST, NOW)).contains(ist(2026, 10, 15, 0, 0));    // 12am = midnight → tomorrow
        assertThat(TimeExpressionParser.parse("at 12 pm", IST, NOW)).contains(ist(2026, 10, 14, 12, 0));   // 12pm = noon, stays
        assertThat(TimeExpressionParser.parse("at 1 pm", IST, NOW)).contains(ist(2026, 10, 14, 13, 0));    // lower am/pm boundary (h==1)
        assertThat(TimeExpressionParser.parse("at 6 am", IST, NOW)).contains(ist(2026, 10, 15, 6, 0));     // am, h!=12 unchanged → tomorrow (past)
        assertThat(TimeExpressionParser.parse("at 23", IST, NOW)).contains(ist(2026, 10, 14, 23, 0));      // 24h boundary (h==23 allowed)
    }

    @Test
    void tonightShiftsBareHourIntoPm() {
        assertThat(TimeExpressionParser.parse("tonight at 9", IST, NOW)).contains(ist(2026, 10, 14, 21, 0)); // 9 → 21:00
        assertThat(TimeExpressionParser.parse("tonight at 11", IST, NOW)).contains(ist(2026, 10, 14, 23, 0)); // 11 → 23:00 (h<12 boundary)
        assertThat(TimeExpressionParser.parse("tonight at 11 pm", IST, NOW)).contains(ist(2026, 10, 14, 23, 0)); // explicit pm not doubled
    }

    @Test
    void isoDateWithAndWithoutTime() {
        assertThat(TimeExpressionParser.parse("on 2026-10-20 18:00", IST, NOW)).contains(ist(2026, 10, 20, 18, 0));
        assertThat(TimeExpressionParser.parse("on 2026-10-20", IST, NOW)).contains(ist(2026, 10, 20, 9, 0)); // default 09:00
        assertThat(TimeExpressionParser.parse("on 2026-10-20 at 7:05", IST, NOW)).contains(ist(2026, 10, 20, 7, 5));
    }

    @Test
    void rejectsNonsenseAndOutOfRange() {
        assertThat(TimeExpressionParser.parse("at 25", IST, NOW)).isEmpty();        // h > 23
        assertThat(TimeExpressionParser.parse("at 24", IST, NOW)).isEmpty();        // boundary h > 23
        assertThat(TimeExpressionParser.parse("at 10:60", IST, NOW)).isEmpty();     // min > 59
        assertThat(TimeExpressionParser.parse("at 13 pm", IST, NOW)).isEmpty();     // h > 12 with am/pm
        assertThat(TimeExpressionParser.parse("at 0 pm", IST, NOW)).isEmpty();      // h < 1 with am/pm
        assertThat(TimeExpressionParser.parse("on 2026-13-01 10:00", IST, NOW)).isEmpty(); // invalid month
        assertThat(TimeExpressionParser.parse("whenever", IST, NOW)).isEmpty();
    }
}
