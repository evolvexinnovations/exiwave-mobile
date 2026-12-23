package com.exiwave.notifications;

import org.junit.jupiter.api.Test;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

class SpacePrefs1223Test {
    @Test
    void circleSwitches() {
        NotificationPreference p = new NotificationPreference(UUID.randomUUID());
        assertThat(p.allowsGroupMessage(true, false)).isTrue();
        p.applyMore(false, null, null, null, null);
        assertThat(p.allowsGroupMessage(true, false)).as("circle messages off").isFalse();
        assertThat(p.allowsGroupMessage(true, true)).as("a mention still rings").isTrue();
        assertThat(p.allowsGroupMessage(false, false)).as("ordinary groups unaffected").isTrue();
        p.applyMore(null, false, null, null, null);
        assertThat(p.allowsGroupMessage(true, true)).isFalse();
        p.applyMore(true, true, false, false, false);
        assertThat(p.allows("circle.announcement")).isFalse();
        assertThat(p.allows("circle.added")).isFalse();
        assertThat(p.allows("channel.post")).isFalse();
        assertThat(p.allows("circle.removed")).isTrue();
        p.apply(null, null, false, null, false, null, null);
        assertThat(p.allowsGroupMessage(false, true)).as("groups off").isFalse();
        assertThat(p.allowsGroupMessage(true, true)).as("circles off").isFalse();
        p.setSpaceChannels("exi-c-soft-off-v1", "", "exi-c-community-defaultg-v1");
        assertThat(NotificationService.spaceChannel("message.new", true, false, p)).isEqualTo("exi-c-soft-off-v1");
        assertThat(NotificationService.spaceChannel("message.new", true, true, p)).isNull();
        assertThat(NotificationService.spaceChannel("channel.post", false, false, p)).isEqualTo("exi-c-community-defaultg-v1");
        assertThat(NotificationService.spaceChannel("message.new", false, false, p)).as("1:1 chats untouched").isNull();
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> p.setSpaceChannels("calls-v3", null, null)).isInstanceOf(com.exiwave.common.error.ApiException.class);
        assertThat(NotificationService.withoutPreview(java.util.Map.of("preview", "x", "channelId", "c"))).containsOnlyKeys("channelId");
    }
}
