package com.exiwave.connect;

import com.exiwave.connect.conversation.OwnerChats;
import org.junit.jupiter.api.Test;

import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

class ChatEndingTest {
    @Test
    void endCommands_onlyClearOnes() {
        for (String s : new String[]{"End chat", "end chat", "  Close chat! ", "end the chat", "STOP CHAT", "chat band karo"}) assertThat(OwnerChats.isEndCommand(s)).as(s).isTrue();
        // ordinary answers never end a chat by accident
        for (String s : new String[]{"end", "done", "bye", "stop", "close", "end chat please, but first my order", "", null}) assertThat(OwnerChats.isEndCommand(s)).as(String.valueOf(s)).isFalse();
    }

    @Test
    void askToEnd_isPoliteAndCarriesTwoButtons() {
        UUID id = UUID.randomUUID();
        Map<String, Object> b = OwnerChats.askToEndBody("Saree House", id);
        assertThat(b.get("kind")).isEqualTo("bbuttons");
        assertThat(String.valueOf(b.get("text"))).contains("anything else Saree House can help you with").contains("1. All done, close chat").contains("2. I still need help");
        @SuppressWarnings("unchecked") Map<String, Object> p = (Map<String, Object>) b.get("bbuttons");
        assertThat(p.get("token")).isEqualTo("end:" + id);
        assertThat(p.get("buttons").toString()).contains(OwnerChats.END_YES).contains(OwnerChats.END_NO);
        assertThat(OwnerChats.thanks("Saree House")).startsWith("Thank you for chatting with Saree House!");
    }
}
