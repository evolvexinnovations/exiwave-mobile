package com.exiwave.connect.analytics;

import org.junit.jupiter.api.Test;

import java.time.Instant;

import static org.assertj.core.api.Assertions.assertThat;

class BusinessAnalyticsBucketsTest {
    @Test void daysIncludeQuietOnes() {
        assertThat(BusinessAnalytics.buckets(Instant.parse("2026-11-28T10:00:00Z"), Instant.parse("2026-12-01T09:00:00Z"), "day"))
                .containsExactly("2026-11-28", "2026-11-29", "2026-11-30", "2026-12-01");
    }
    @Test void weeksStartOnMonday() {   // date_trunc('week') is ISO: Monday
        assertThat(BusinessAnalytics.buckets(Instant.parse("2026-11-04T00:00:00Z"), Instant.parse("2026-11-20T00:00:00Z"), "week"))
                .containsExactly("2026-11-02", "2026-11-09", "2026-11-16");
    }
    @Test void months() {
        assertThat(BusinessAnalytics.buckets(Instant.parse("2026-09-15T00:00:00Z"), Instant.parse("2026-12-01T00:00:00Z"), "month"))
                .containsExactly("2026-09-01", "2026-10-01", "2026-11-01", "2026-12-01");
    }
    @Test void capped() {
        assertThat(BusinessAnalytics.buckets(Instant.parse("2020-01-01T00:00:00Z"), Instant.parse("2026-01-01T00:00:00Z"), "day")).hasSize(500);
    }
}
