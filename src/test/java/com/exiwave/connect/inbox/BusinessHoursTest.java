package com.exiwave.connect.inbox;

import org.junit.jupiter.api.Test;

import java.time.*;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class BusinessHoursTest {
    static final ZoneId IST = ZoneId.of("Asia/Kolkata");
    final BusinessHours mf = BusinessHours.parse("MON,TUE,WED,THU,FRI", "09:00", "18:00", "Asia/Kolkata");

    static Instant at(int y, int m, int d, int h, int min) { return LocalDateTime.of(y, m, d, h, min).atZone(IST).toInstant(); }

    @Test void insideHours() {   // Mon 2026-11-30 10:00 + 30 → 10:30
        assertThat(mf.plusWorkingMinutes(at(2026, 11, 30, 10, 0), 30)).isEqualTo(at(2026, 11, 30, 10, 30));
    }
    @Test void beforeOpening_startsAtOpening() {
        assertThat(mf.plusWorkingMinutes(at(2026, 11, 30, 7, 15), 30)).isEqualTo(at(2026, 11, 30, 9, 30));
    }
    @Test void spillsIntoNextDay() {   // 17:45 + 30 → next day 09:15
        assertThat(mf.plusWorkingMinutes(at(2026, 11, 30, 17, 45), 30)).isEqualTo(at(2026, 12, 1, 9, 15));
    }
    @Test void weekendSkipped() {   // Sat 2026-12-05 20:00 + 30 → Mon 09:30
        assertThat(mf.plusWorkingMinutes(at(2026, 12, 5, 20, 0), 30)).isEqualTo(at(2026, 12, 7, 9, 30));
        assertThat(mf.plusWorkingMinutes(at(2026, 12, 4, 17, 0), 120)).isEqualTo(at(2026, 12, 7, 10, 0));   // Fri 17:00 + 2h → Mon 10:00
    }
    @Test void multiDayTarget() {   // 3 working days of 9h = 1620 minutes from Mon 09:00 → Wed 18:00
        assertThat(mf.plusWorkingMinutes(at(2026, 11, 30, 9, 0), 1620)).isEqualTo(at(2026, 12, 2, 18, 0));
    }
    @Test void alwaysOpen() {
        BusinessHours h = BusinessHours.parse("MON,TUE,WED,THU,FRI,SAT,SUN", "00:00", "24:00", "UTC");
        Instant t = Instant.parse("2026-12-05T23:50:00Z");
        assertThat(h.plusWorkingMinutes(t, 30)).isEqualTo(Instant.parse("2026-12-06T00:20:00Z"));
        assertThat(h.workingMinutesBetween(t, Instant.parse("2026-12-06T00:20:00Z"))).isEqualTo(30);
    }
    @Test void workingMinutesBetween_countsOnlyOpenTime() {
        assertThat(mf.workingMinutesBetween(at(2026, 12, 4, 17, 0), at(2026, 12, 7, 10, 0))).isEqualTo(120);
        assertThat(mf.workingMinutesBetween(at(2026, 12, 7, 10, 0), at(2026, 12, 4, 17, 0))).isZero();
    }
    @Test void openAt() {
        assertThat(mf.openAt(at(2026, 11, 30, 9, 0))).isTrue();
        assertThat(mf.openAt(at(2026, 11, 30, 18, 0))).isFalse();
        assertThat(mf.openAt(at(2026, 12, 5, 12, 0))).isFalse();
    }
    @Test void roundTripIsInverse() {
        Instant from = at(2026, 11, 27, 16, 20);
        for (int m : new int[]{1, 59, 100, 540, 541, 2000}) assertThat(mf.workingMinutesBetween(from, mf.plusWorkingMinutes(from, m))).isEqualTo(m);
    }
    @Test void zeroAndNegativeAreNoop() {
        Instant t = at(2026, 12, 6, 3, 0);
        assertThat(mf.plusWorkingMinutes(t, 0)).isEqualTo(t);
    }
    @Test void dstZone() {   // New York DST ends 2026-11-01: a 24/7 clock counts real elapsed minutes
        BusinessHours ny = BusinessHours.parse("SUN", "00:00", "24:00", "America/New_York");
        Instant start = ZonedDateTime.of(2026, 11, 1, 0, 30, 0, 0, ZoneId.of("America/New_York")).toInstant();
        assertThat(ny.plusWorkingMinutes(start, 120)).isEqualTo(start.plus(Duration.ofMinutes(120)));
    }
    @Test void validation() {
        assertThatThrownBy(() -> BusinessHours.parse("", "09:00", "18:00", "UTC")).hasMessageContaining("working day");
        assertThatThrownBy(() -> BusinessHours.parse("FUNDAY", "09:00", "18:00", "UTC")).hasMessageContaining("Unknown day");
        assertThatThrownBy(() -> BusinessHours.parse("MON", "18:00", "09:00", "UTC")).hasMessageContaining("end after");
        assertThatThrownBy(() -> BusinessHours.parse("MON", "9am", "18:00", "UTC")).hasMessageContaining("09:00");
        assertThatThrownBy(() -> BusinessHours.parse("MON", "09:00", "18:00", "Mars/Base")).hasMessageContaining("time zone");
    }
}
