package com.exiwave.notifications.push;

import org.junit.jupiter.api.Test;

import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/** 29 Dec: the "phone counted as online" wake-up carries fallback=1 so the phone can show the banner itself. */
class SilentFallback1229Test {
    @Test
    void fallbackFlagTravelsInTheSilentWakeUp() {
        var m = new PushProvider.PushMessage("o1", "ExponentPushToken[x]", ExpoPushProvider.SILENT_SYNC_TYPE,
                Map.of("envelopeId", "e1", "senderId", "s1", "conversationType", "DIRECT", "fallback", "1"), true);
        @SuppressWarnings("unchecked")
        Map<String, String> data = (Map<String, String>) ExpoPushProvider.silentSync(m, false).get("data");
        assertThat(data).containsEntry("fallback", "1").containsEntry("type", "message.sync").containsEntry("shown", "0");
    }

    @Test
    void mutedWakeUpHasNoFallback() {
        var m = new PushProvider.PushMessage("o2", "ExponentPushToken[x]", ExpoPushProvider.SILENT_SYNC_TYPE,
                Map.of("envelopeId", "e2", "senderId", "s1"), true);
        @SuppressWarnings("unchecked")
        Map<String, String> data = (Map<String, String>) ExpoPushProvider.silentSync(m, false).get("data");
        assertThat(data).doesNotContainKey("fallback");
    }
}
