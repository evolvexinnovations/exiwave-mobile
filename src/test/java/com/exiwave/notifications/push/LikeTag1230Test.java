package com.exiwave.notifications.push;

import org.junit.jupiter.api.Test;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/** 30 Dec: "Someone liked your status." and the app's named notice share one Android tag (replaced, not stacked). */
class LikeTag1230Test {
    @Test
    void sameTagAsTheAppsNamedNotice() {
        assertThat(ExpoPushProvider.likeTag("status.like", Map.of("statusId", "s1", "likerId", "u1"))).isEqualTo("slike:s1:u1");
    }

    @Test
    void otherPushesAndIncompleteOnesHaveNoLikeTag() {
        assertThat(ExpoPushProvider.likeTag("message.new", Map.of("statusId", "s1", "likerId", "u1"))).isNull();
        assertThat(ExpoPushProvider.likeTag("status.like", Map.of("likerId", "u1"))).isNull();
        assertThat(ExpoPushProvider.likeTag("status.like", null)).isNull();
    }
}
