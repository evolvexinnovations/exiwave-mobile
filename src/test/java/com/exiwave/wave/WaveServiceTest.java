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
import java.time.ZoneOffset;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class WaveServiceTest {
    private final Clock clock = Clock.fixed(Instant.parse("2026-10-23T10:00:00Z"), ZoneOffset.UTC);
    private final AuthenticatedUser sender = new AuthenticatedUser(UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID());
    private final AuthenticatedUser receiver = new AuthenticatedUser(UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID());

    private WaveService service() {
        CallService calls = mock(CallService.class);
        when(calls.livekitEnabled()).thenReturn(true);
        when(calls.mintLiveKit(anyString(), anyString())).thenAnswer(i -> new LiveKitAccess("wss://x", i.getArgument(0), "tok", i.getArgument(1), clock.instant()));
        return new WaveService(calls, mock(RateLimiter.class), clock, new SimpleMeterRegistry());
    }

    @Test
    void senderGetsCodeReceiverJoinsSameRoomOnlyOnce() {
        WaveService w = service();
        var s = w.start(sender, "photo.jpg", 1234);
        assertThat(s.code()).hasSize(6);
        assertThat(s.livekit().room()).isEqualTo("wave-" + s.code());
        var j = w.join(receiver, s.code(), "ip");
        assertThat(j.fileName()).isEqualTo("photo.jpg");
        assertThat(j.livekit().room()).isEqualTo(s.livekit().room());
        AuthenticatedUser third = new AuthenticatedUser(UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID());
        assertThatThrownBy(() -> w.join(third, s.code(), "ip2")).isInstanceOf(ApiException.class);
    }

    @Test
    void ownerCannotJoinOwnCodeAndUnknownCodeFails() {
        WaveService w = service();
        var s = w.start(sender, "a.pdf", 10);
        assertThatThrownBy(() -> w.join(sender, s.code(), "ip")).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> w.join(receiver, "000000", "ip")).isInstanceOf(ApiException.class);
    }
}
