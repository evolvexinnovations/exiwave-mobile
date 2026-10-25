package com.exiwave.notifications.push;

import org.junit.jupiter.api.Test;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

class ExpoPushProviderTest {
    @Test
    void personalGroupAndCommunityPushesUseDistinctChannelsAndSounds() {
        Map<String, String> direct = Map.of("conversationType", "DIRECT");
        Map<String, String> group = Map.of("conversationType", "GROUP");
        assertThat(ExpoPushProvider.channel("message.new", direct)).isEqualTo("messages-v2");
        assertThat(ExpoPushProvider.channel("message.new", group)).isEqualTo("groups-v2");
        assertThat(ExpoPushProvider.channel("group.invite", Map.of())).isEqualTo("groups-v2");
        assertThat(ExpoPushProvider.channel("circle.invite", Map.of())).isEqualTo("communities-v2");
        assertThat(ExpoPushProvider.channel("call.incoming", Map.of())).isEqualTo("calls-v2");
        assertThat(ExpoPushProvider.sound("message.new", direct)).isEqualTo("personal.wav");
        assertThat(ExpoPushProvider.sound("message.new", group)).isEqualTo("group.wav");
        assertThat(ExpoPushProvider.sound("circle.invite", Map.of())).isEqualTo("community.wav");
        assertThat(ExpoPushProvider.sound("call.cancelled", Map.of())).isNull();
        assertThat(ExpoPushProvider.title("message.new", group)).isEqualTo("New group message");
        assertThat(ExpoPushProvider.title("message.new", direct)).isEqualTo("New message");
    }
}
