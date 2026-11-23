package com.exiwave.notifications.push;

import org.junit.jupiter.api.Test;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/** Row 127 (23 Nov 2026): a closed app shows "You were mentioned" only to the mentioned member. */
class MentionTitleTest {
    @Test
    void mentionTitle() {
        assertThat(ExpoPushProvider.title("message.new", Map.of("conversationType", "GROUP", "mention", "1"))).isEqualTo("You were mentioned in a group");
        assertThat(ExpoPushProvider.title("message.new", Map.of("conversationType", "GROUP"))).isEqualTo("New group message");
        assertThat(ExpoPushProvider.title("message.new", Map.of("conversationType", "DIRECT"))).isEqualTo("New message");
    }
}
