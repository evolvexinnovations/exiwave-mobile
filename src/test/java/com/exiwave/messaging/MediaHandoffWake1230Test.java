package com.exiwave.messaging;

import com.exiwave.identity.Device;
import com.exiwave.identity.Platform;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** 30 Dec: my web's "media-request" to myself wakes my phone (silently); nothing else sent to myself pushes. */
class MediaHandoffWake1230Test {
    private static final Instant NOW = Instant.parse("2026-12-30T10:00:00Z");

    private static MessageEnvelope self(UUID me, UUID fromDevice, String type) {
        return new MessageEnvelope(me, fromDevice, "c", "DIRECT", me, null, type, null, new byte[]{1}, 1L, NOW, NOW.plusSeconds(3600));
    }

    @Test
    void mediaRequestWakesMyOtherDevice_notTheSendingOne_notOthers() {
        UUID me = UUID.randomUUID();
        Device phone = new Device(me, "phone", Platform.ANDROID, "1.1.30", NOW);
        Device web = new Device(me, "web", Platform.WEB, "web", NOW);
        Device someoneElse = new Device(UUID.randomUUID(), "x", Platform.ANDROID, "1", NOW);
        MessageEnvelope req = self(me, web.getId(), "media-request");
        assertThat(MessagingService.wakesOwnDevice(req, phone)).isTrue();
        assertThat(MessagingService.wakesOwnDevice(req, web)).isFalse();
        assertThat(MessagingService.wakesOwnDevice(req, someoneElse)).isFalse();
        assertThat(MessagingService.pushTypeFor("media-request")).isEqualTo(MessagingService.SILENT_SYNC_PUSH);
    }

    @Test
    void otherSelfMessagesStillDoNotPush() {
        UUID me = UUID.randomUUID();
        Device phone = new Device(me, "phone", Platform.ANDROID, "1.1.30", NOW);
        Device web = new Device(me, "web", Platform.WEB, "web", NOW);
        for (String t : new String[]{"text", "media", "media-reply", "phonebook", null}) {
            assertThat(MessagingService.wakesOwnDevice(self(me, web.getId(), t), phone)).as(String.valueOf(t)).isFalse();
        }
    }
}
