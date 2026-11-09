package com.exiwave.notifications;

import org.junit.jupiter.api.Test;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/** A chat muted in the app (8 hours / 1 week / always) gets no message push while the app is closed. */
class MutedChatPushTest {
    @Test
    void messagePushesMapToTheAppsChatKey() {
        assertThat(NotificationService.chatKeyOf("message.new", Map.of("conversationType", "GROUP", "groupId", "AB12CD34-0000-0000-0000-000000000001", "senderId", "x")))
                .isEqualTo("group:ab12cd34-0000-0000-0000-000000000001");
        assertThat(NotificationService.chatKeyOf("message.new", Map.of("conversationType", "DIRECT", "groupId", "", "senderId", "11111111-2222-3333-4444-555555555555")))
                .isEqualTo("direct:11111111-2222-3333-4444-555555555555");
        assertThat(NotificationService.chatKeyOf("call.incoming", Map.of("senderId", "x"))).isNull(); // calls always ring
        assertThat(NotificationService.chatKeyOf("message.new", Map.of())).isNull();
    }

    @Test
    void mutedUntilRules() {
        long now = 1_000_000L;
        assertThat(NotificationService.isMuted(-1L, now)).isTrue();          // always
        assertThat(NotificationService.isMuted(now + 1, now)).isTrue();      // 8 h / 1 week not over yet
        assertThat(NotificationService.isMuted(now - 1, now)).isFalse();     // mute ended
        assertThat(NotificationService.isMuted(0L, now)).isFalse();          // unmuted
        assertThat(NotificationService.isMuted(null, now)).isFalse();
    }
}
