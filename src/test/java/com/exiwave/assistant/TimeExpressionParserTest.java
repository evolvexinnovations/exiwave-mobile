package com.exiwave.assistant;

import org.junit.jupiter.api.Test;

import java.time.*;

import static org.assertj.core.api.Assertions.assertThat;

class TimeExpressionParserTest {
    private static final ZoneId IST = ZoneId.of("Asia/Kolkata");
    private static final Instant NOW = ZonedDateTime.of(2026, 10, 14, 10, 13, 0, 0, IST).toInstant();

    @Test
    void relative() {
        assertThat(TimeExpressionParser.parse("in 30 minutes", IST, NOW)).contains(NOW.plusSeconds(1800));
        assertThat(TimeExpressionParser.parse("in 2 hours", IST, NOW)).contains(NOW.plusSeconds(7200));
    }

    @Test
    void absoluteTodayOrTomorrow() {
        assertThat(TimeExpressionParser.parse("at 6 pm", IST, NOW)).contains(ZonedDateTime.of(2026, 10, 14, 18, 0, 0, 0, IST).toInstant());
        assertThat(TimeExpressionParser.parse("at 9", IST, NOW)).contains(ZonedDateTime.of(2026, 10, 15, 9, 0, 0, 0, IST).toInstant()); // already past 9 today
        assertThat(TimeExpressionParser.parse("tomorrow at 9:30", IST, NOW)).contains(ZonedDateTime.of(2026, 10, 15, 9, 30, 0, 0, IST).toInstant());
        assertThat(TimeExpressionParser.parse("at 12 am", IST, NOW)).contains(ZonedDateTime.of(2026, 10, 15, 0, 0, 0, 0, IST).toInstant());
        assertThat(TimeExpressionParser.parse("on 2026-10-20 18:00", IST, NOW)).contains(ZonedDateTime.of(2026, 10, 20, 18, 0, 0, 0, IST).toInstant());
    }

    @Test
    void rejectsNonsense() {
        assertThat(TimeExpressionParser.parse("at 25", IST, NOW)).isEmpty();
        assertThat(TimeExpressionParser.parse("at 13 pm", IST, NOW)).isEmpty();
        assertThat(TimeExpressionParser.parse("whenever", IST, NOW)).isEmpty();
    }
}
