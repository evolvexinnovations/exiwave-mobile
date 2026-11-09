package com.exiwave.connect;

import com.exiwave.connect.workflow.ScheduleRule;
import org.junit.jupiter.api.Test;

import java.time.*;
import java.util.*;

import static org.assertj.core.api.Assertions.*;

class ScheduleRuleTest {
    static Instant ist(String localDateTime) { return LocalDateTime.parse(localDateTime).atZone(ScheduleRule.INDIA).toInstant(); }

    @Test
    void everyDayAtNine_indiaTime() {
        ScheduleRule r = ScheduleRule.fromConfig(Map.of("time", "09:00")).orElseThrow();
        assertThat(r.days()).hasSize(7);
        assertThat(r.next(ist("2026-11-09T08:59"))).isEqualTo(ist("2026-11-09T09:00"));
        assertThat(r.next(ist("2026-11-09T09:00"))).isEqualTo(ist("2026-11-10T09:00"));   // strictly after
        assertThat(r.next(ist("2026-11-09T23:30"))).isEqualTo(ist("2026-11-10T09:00"));
        assertThat(r.describe()).isEqualTo("Every day at 9:00 am (India time)");
    }

    @Test
    void chosenDays_skipTheOthers() {
        ScheduleRule r = ScheduleRule.fromConfig(Map.of("time", "18:30", "days", List.of("mon", "Wednesday", "FRI"))).orElseThrow();
        // 2026-11-09 is a Monday
        assertThat(r.next(ist("2026-11-09T19:00"))).isEqualTo(ist("2026-11-11T18:30"));
        assertThat(r.next(ist("2026-11-13T18:31"))).isEqualTo(ist("2026-11-16T18:30"));
        assertThat(r.describe()).isEqualTo("Mon, Wed, Fri at 6:30 pm (India time)");
        assertThat(ScheduleRule.fromConfig(Map.of("time", "7:05", "days", "MON TUE WED THU FRI SAT")).orElseThrow().describe())
                .isEqualTo("Monday to Saturday at 7:05 am (India time)");
    }

    @Test
    void encodeDecode_roundTrip_andOtherZones() {
        ScheduleRule r = ScheduleRule.fromConfig(Map.of("time", "07:05", "days", "SAT,SUN", "timeZone", "Europe/London")).orElseThrow();
        assertThat(r.encode()).isEqualTo("07:05 SAT,SUN Europe/London");
        assertThat(ScheduleRule.decode(r.encode())).isEqualTo(r);
        // the clocks go back in London on 2026-10-25; 07:05 local is still 07:05 local
        assertThat(r.next(Instant.parse("2026-10-24T08:00:00Z"))).isEqualTo(Instant.parse("2026-10-25T07:05:00Z"));
    }

    @Test
    void badInput_isExplainedPlainly() {
        assertThat(ScheduleRule.fromConfig(Map.of("intervalMinutes", 60))).isEmpty();
        assertThat(ScheduleRule.fromConfig(Map.of("time", " "))).isEmpty();
        assertThatThrownBy(() -> ScheduleRule.fromConfig(Map.of("time", "25:00"))).hasMessageContaining("09:00");
        assertThatThrownBy(() -> ScheduleRule.fromConfig(Map.of("time", "9am"))).hasMessageContaining("09:00");
        assertThatThrownBy(() -> ScheduleRule.fromConfig(Map.of("time", "09:00", "days", List.of("someday")))).hasMessageContaining("MON");
        assertThatThrownBy(() -> ScheduleRule.fromConfig(Map.of("time", "09:00", "timeZone", "Mars/Base"))).hasMessageContaining("time zone");
    }

    @Test
    void edgeInputs_noConfig_blankZone_looseDayLists_andOtherZoneWording() {
        assertThat(ScheduleRule.fromConfig(null)).isEmpty();
        assertThat(ScheduleRule.fromConfig(Map.of("time", "  "))).isEmpty();
        Map<String, Object> blankZone = new HashMap<>(Map.of("time", "09:00", "timeZone", " "));
        assertThat(ScheduleRule.fromConfig(blankZone).orElseThrow().zone()).isEqualTo(ScheduleRule.INDIA);
        // a text list with leading spaces / doubled commas, and a blank text = every day
        assertThat(ScheduleRule.fromConfig(Map.of("time", "09:00", "days", " mon,, wednesday ")).orElseThrow().days())
                .containsExactly(DayOfWeek.MONDAY, DayOfWeek.WEDNESDAY);
        assertThat(ScheduleRule.fromConfig(Map.of("time", "09:00", "days", "   ")).orElseThrow().days()).hasSize(7);
        ScheduleRule dubai = ScheduleRule.fromConfig(Map.of("time", "18:30", "days", List.of("FRI"), "timeZone", "Asia/Dubai")).orElseThrow();
        assertThat(dubai.describe()).isEqualTo("Fri at 6:30 pm (Asia/Dubai)");
        assertThat(ScheduleRule.fromConfig(Map.of("time", "07:05")).orElseThrow().describe()).isEqualTo("Every day at 7:05 am (India time)");
        // exactly at the run time → the next one, a week later for a weekly rule
        Instant fri = LocalDateTime.parse("2026-11-13T18:30").atZone(ZoneId.of("Asia/Dubai")).toInstant();
        assertThat(dubai.next(fri)).isEqualTo(fri.plus(Duration.ofDays(7)));
        assertThat(dubai.next(fri.minusSeconds(1))).isEqualTo(fri);
    }
}
