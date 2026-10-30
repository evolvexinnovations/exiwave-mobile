package com.exiwave.it;

import com.exiwave.common.events.DomainEvents;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.context.event.ApplicationEvents;
import org.springframework.test.context.event.RecordApplicationEvents;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** Chat settings (pin / archive / mute / favourite / unread / starred / clear / delete) are per account and pushed to the other devices. */
@RecordApplicationEvents
class ChatSettingsSyncIT extends AbstractIT {
    @Autowired ApplicationEvents events;

    private static String direct(UUID id) { return "direct:" + id; }

    @Test
    void changesOnThePhone_showOnWeb_andAreOwnerOnly() throws Exception {
        Session phone = signUp();
        Session web = signIn(phone.phone(), null, "WEB");
        Session other = signUp();
        String chat = direct(other.userId());

        events.clear();
        JsonNode v = data(patchJson("/api/v1/chat-settings/" + chat, phone, Map.of("pinned", true, "favourite", true, "mutedUntil", -1, "star", List.of("m-1", "m-2")))
                .andExpect(status(200)).andReturn());
        assertThat(v.get("pinned").asBoolean()).isTrue();
        assertThat(v.get("mutedUntil").asLong()).isEqualTo(-1L);
        assertThat(v.get("starred")).hasSize(2);
        // the web device is told; the phone that made the change is not
        List<DomainEvents.RealtimeFrame> frames = events.stream(DomainEvents.RealtimeFrame.class).filter(f -> "chat-settings.updated".equals(f.type())).toList();
        assertThat(frames).extracting(DomainEvents.RealtimeFrame::deviceId).containsExactly(web.deviceId());

        // web sees the same state
        JsonNode all = data(getAs("/api/v1/chat-settings", web).andExpect(status(200)).andReturn());
        assertThat(all.get("chats")).hasSize(1);
        assertThat(all.get("chats").get(0).get("conversationKey").asText()).isEqualTo(chat);
        assertThat(all.get("chats").get(0).get("favourite").asBoolean()).isTrue();
        assertThat(all.get("starred")).hasSize(2);
        // other users never see them
        assertThat(data(getAs("/api/v1/chat-settings", other).andReturn()).get("chats")).isEmpty();

        // archive unpins (WhatsApp), unmute with 0, unstar
        v = data(patchJson("/api/v1/chat-settings/" + chat, web, Map.of("archived", true, "mutedUntil", 0, "unstar", List.of("m-1"))).andExpect(status(200)).andReturn());
        assertThat(v.get("archived").asBoolean()).isTrue();
        assertThat(v.get("pinned").asBoolean()).isFalse();
        assertThat(v.path("mutedUntil").isNull() || v.path("mutedUntil").isMissingNode()).isTrue();
        assertThat(v.get("starred")).hasSize(1);
    }

    @Test
    void pinLimit_clearAndDelete_andValidation() throws Exception {
        Session me = signUp();
        for (int i = 0; i < 3; i++) patchJson("/api/v1/chat-settings/" + direct(UUID.randomUUID()), me, Map.of("pinned", true)).andExpect(status(200));
        patchJson("/api/v1/chat-settings/" + direct(UUID.randomUUID()), me, Map.of("pinned", true)).andExpect(status(409));

        String chat = "group:" + UUID.randomUUID();
        patchJson("/api/v1/chat-settings/" + chat, me, Map.of("star", List.of("x1"), "favourite", true)).andExpect(status(200));
        JsonNode cleared = data(patchJson("/api/v1/chat-settings/" + chat, me, Map.of("clear", true)).andExpect(status(200)).andReturn());
        assertThat(cleared.get("clearedAt").asText()).isNotBlank();
        assertThat(cleared.get("starred")).isEmpty();                     // clearing drops stars in that chat
        Map<String, Object> del = new HashMap<>(); del.put("delete", true);
        JsonNode deleted = data(patchJson("/api/v1/chat-settings/" + chat, me, del).andExpect(status(200)).andReturn());
        assertThat(deleted.get("deletedAt").asText()).isNotBlank();
        assertThat(deleted.get("favourite").asBoolean()).isFalse();
        // a clear point never moves backwards (a stale device can't resurrect messages)
        JsonNode stale = data(patchJson("/api/v1/chat-settings/" + chat, me, Map.of("clearedAt", "2020-01-01T00:00:00Z")).andExpect(status(200)).andReturn());
        assertThat(stale.get("clearedAt").asText()).isEqualTo(deleted.get("clearedAt").asText());

        patchJson("/api/v1/chat-settings/not-a-chat", me, Map.of("pinned", true)).andExpect(status(400));
        patchJson("/api/v1/chat-settings/" + chat, me, Map.of("mutedUntil", -5)).andExpect(status(400));
        patchJson("/api/v1/chat-settings/" + chat, me, Map.of("star", List.of("<script>"))).andExpect(status(200)); // invalid ids are ignored
        assertThat(data(getAs("/api/v1/chat-settings", me).andReturn()).get("starred")).isEmpty();
    }
}
