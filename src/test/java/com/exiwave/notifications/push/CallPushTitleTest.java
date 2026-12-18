package com.exiwave.notifications.push;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;
import org.junit.jupiter.api.Test;

/** 18 Dec (owner): a call push names the caller ("Gowthami" / "Incoming voice call") when names are allowed. */
class CallPushTitleTest {

    @Test
    void namedCaller() {
        Map<String, String> d = Map.of("callerName", "Gowthami @ Evolve X", "media", "AUDIO");
        assertThat(ExpoPushProvider.callTitle("call.incoming", d)).isEqualTo("Gowthami @ Evolve X");
        assertThat(ExpoPushProvider.callBody("call.incoming", d)).isEqualTo("Incoming voice call");
        assertThat(ExpoPushProvider.callBody("call.incoming", Map.of("callerName", "A", "media", "VIDEO"))).isEqualTo("Incoming video call");
        assertThat(ExpoPushProvider.callBody("call.missed", d)).isEqualTo("Missed voice call");
    }

    @Test
    void noNameKeepsTheGenericText() {
        assertThat(ExpoPushProvider.callTitle("call.incoming", Map.of("media", "AUDIO"))).isNull();
        assertThat(ExpoPushProvider.callBody("call.incoming", Map.of())).isNull();
        assertThat(ExpoPushProvider.callTitle("message.new", Map.of("callerName", "X"))).isNull();
    }
}
