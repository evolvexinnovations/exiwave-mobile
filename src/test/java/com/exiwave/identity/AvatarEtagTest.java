package com.exiwave.identity;

import org.junit.jupiter.api.Test;

import java.time.Instant;

import static org.assertj.core.api.Assertions.assertThat;

class AvatarEtagTest {
    @Test
    void etagChangesWithThePhoto() {
        Instant a = Instant.parse("2026-11-23T10:00:00Z");
        assertThat(AvatarService.etagFor(a)).isNotEqualTo(AvatarService.etagFor(a.plusMillis(1)));
        assertThat(AvatarService.etagFor(a)).startsWith("\"").endsWith("\"");
    }

    @Test
    void onlyTheSameVersionIsNotModified() {
        Instant a = Instant.parse("2026-11-23T10:00:00Z");
        String e = AvatarService.etagFor(a);
        assertThat(AvatarService.notModified(e, e)).isTrue();
        assertThat(AvatarService.notModified("W/" + e, e)).isTrue();
        assertThat(AvatarService.notModified("\"x\", " + e, e)).isTrue();
        assertThat(AvatarService.notModified(AvatarService.etagFor(a.minusSeconds(60)), e)).isFalse();
        assertThat(AvatarService.notModified(null, e)).isFalse();
        assertThat(AvatarService.notModified("", e)).isFalse();
    }
}
