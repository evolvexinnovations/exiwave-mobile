package com.exiwave.wave;

import com.exiwave.calls.CallService;
import com.exiwave.calls.dto.CallDtos.LiveKitAccess;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import org.junit.jupiter.api.Test;

import java.time.Clock;
import java.time.Instant;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;

/** Chat transfer over Wave: only the same account can join, with distinct room identities; normal waves unchanged. */
class WaveTransferTest {
    private final CallService calls = mock(CallService.class);
    private final WaveService wave = new WaveService(calls, mock(RateLimiter.class), Clock.systemUTC(), new SimpleMeterRegistry());
    private final UUID a = UUID.randomUUID(), b = UUID.randomUUID();

    private AuthenticatedUser user(UUID id) { return new AuthenticatedUser(id, UUID.randomUUID(), UUID.randomUUID()); }

    WaveTransferTest() {
        when(calls.livekitEnabled()).thenReturn(true);
        when(calls.mintLiveKit(anyString(), anyString())).thenAnswer(inv -> new LiveKitAccess("wss://x", inv.getArgument(0), "t", inv.getArgument(1), Instant.now()))
        ;
    }

    @Test
    void transfer_onlySameAccount_distinctIdentities() {
        var s = wave.start(user(a), "chats.bin", 1000, true);
        assertThat(s.livekit().identity()).isEqualTo(a + ":old");
        assertThatThrownBy(() -> wave.join(user(b), s.code(), "ip")).isInstanceOf(ApiException.class);
        var j = wave.join(user(a), s.code(), "ip");
        assertThat(j.livekit().identity()).isEqualTo(a + ":new");
        assertThat(j.livekit().room()).isEqualTo(s.livekit().room());
    }

    @Test
    void normalWave_stillRejectsOwnCode() {
        var s = wave.start(user(a), "photo.jpg", 1000);
        assertThat(s.livekit().identity()).isEqualTo(a.toString());
        assertThatThrownBy(() -> wave.join(user(a), s.code(), "ip")).isInstanceOf(ApiException.class);
        assertThat(wave.join(user(b), s.code(), "ip").senderId()).isEqualTo(a);
    }
}
