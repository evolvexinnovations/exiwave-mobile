package com.exiwave.notifications.push;

import org.junit.jupiter.api.Test;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/** 11 Dec (owner): one banner per chat - shared Android tag, name when allowed, and a count. */
class ChatGroupingPushTest {
    @Test
    void titleBodyAndTag() {
        Map<String, String> g = Map.of("conversationType", "GROUP", "groupId", "ABC", "senderId", "S1", "unread", "5", "chatName", "Exi Stars");
        assertThat(ExpoPushProvider.messageTitle(g)).isEqualTo("Exi Stars");
        assertThat(ExpoPushProvider.messageBody(g)).isEqualTo("5 new messages");
        assertThat(ExpoPushProvider.chatTag(g)).isEqualTo("chat:group:abc");

        Map<String, String> d = Map.of("conversationType", "DIRECT", "groupId", "", "senderId", "S1", "unread", "1");
        assertThat(ExpoPushProvider.messageTitle(d)).isEqualTo("New message");
        assertThat(ExpoPushProvider.messageBody(d)).isEqualTo("You have a new message.");
        assertThat(ExpoPushProvider.chatTag(d)).isEqualTo("chat:direct:s1");

        assertThat(ExpoPushProvider.messageTitle(Map.of("conversationType", "GROUP", "chatName", "Team", "mention", "1"))).isEqualTo("Team - you were mentioned");
        assertThat(ExpoPushProvider.messageBody(Map.of("unread", "x"))).isEqualTo("You have a new message.");
    }
}
