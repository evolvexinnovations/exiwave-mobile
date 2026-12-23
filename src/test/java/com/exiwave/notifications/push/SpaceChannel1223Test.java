package com.exiwave.notifications.push;

import org.junit.jupiter.api.Test;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

class SpaceChannel1223Test {
    @Test
    void customChannelOnlyWhenValid() {
        assertThat(ExpoPushProvider.channelFor("message.new", Map.of("conversationType", "GROUP", "androidChannel", "exi-c-soft-off-v1"))).isEqualTo("exi-c-soft-off-v1");
        assertThat(ExpoPushProvider.channelFor("message.new", Map.of("conversationType", "GROUP"))).isEqualTo("groups-v2");
        assertThat(ExpoPushProvider.channelFor("message.new", Map.of("conversationType", "GROUP", "androidChannel", "calls-v3"))).isEqualTo("groups-v2");
        assertThat(ExpoPushProvider.channelFor("call.incoming", Map.of("androidChannel", "exi-c-soft-off-v1"))).isEqualTo("calls-v3");
    }
}
