package com.exiwave.transfer;

import com.exiwave.calls.CallService;
import com.exiwave.calls.dto.CallDtos.LiveKitAccess;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;

/** TC-301: chat transfer (same account only) survives; Wave file sharing to other people is gone. */
class ChatTransferServiceTest {
    private final Clock clock = Clock.fixed(Instant.parse("2026-11-30T10:00:00Z"), ZoneOffset.UTC);
    private final CallService calls = mock(CallService.class);
    private final ChatTransferService transfers = new ChatTransferService(calls, mock(RateLimiter.class), clock, new SimpleMeterRegistry());
    private final UUID a = UUID.randomUUID(), b = UUID.randomUUID();

    private AuthenticatedUser user(UUID id) { return new AuthenticatedUser(id, UUID.randomUUID(), UUID.randomUUID()); }

    ChatTransferServiceTest() {
        when(calls.livekitEnabled()).thenReturn(true);
        when(calls.mintLiveKit(anyString(), anyString())).thenAnswer(i -> new LiveKitAccess("wss://x", i.getArgument(0), "t", i.getArgument(1), clock.instant()));
    }

    @Test
    void sameAccountOnly_distinctIdentities_sameRoom() {
        var s = transfers.start(user(a), 1000);
        assertThat(s.code()).hasSize(6);
        assertThat(s.livekit().identity()).isEqualTo(a + ":old");
        assertThatThrownBy(() -> transfers.join(user(b), s.code(), "ip")).isInstanceOf(ApiException.class)
                .satisfies(e -> assertThat(((ApiException) e).code()).isEqualTo(ErrorCode.RESOURCE_NOT_FOUND));
        var j = transfers.join(user(a), s.code(), "ip");
        assertThat(j.livekit().identity()).isEqualTo(a + ":new");
        assertThat(j.livekit().room()).isEqualTo(s.livekit().room()).isEqualTo("wave-" + s.code());
        assertThatThrownBy(() -> transfers.join(user(a), "000000", "ip")).isInstanceOf(ApiException.class);
    }

    @Test
    void sizeLimits() {
        assertThatThrownBy(() -> transfers.start(user(a), 0)).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> transfers.start(user(a), 201L * 1024 * 1024)).isInstanceOf(ApiException.class);
    }

    @Test
    void legacyWaveEndpoint_refusesFileSharing_keepsTransfer() {
        var api = new ChatTransferController(transfers);
        assertThatThrownBy(() -> api.legacyStart(user(a), new ChatTransferController.LegacyStartRequest("photo.jpg", 100, null)))
                .isInstanceOf(ApiException.class)
                .satisfies(e -> {
                    assertThat(((ApiException) e).code()).isEqualTo(ErrorCode.GONE);
                    assertThat(e.getMessage()).contains("discontinued");
                });
        assertThatThrownBy(() -> api.legacyStart(user(a), new ChatTransferController.LegacyStartRequest("photo.jpg", 100, false)))
                .isInstanceOf(ApiException.class);
        var s = api.legacyStart(user(a), new ChatTransferController.LegacyStartRequest("chats.bin", 100, true)).data();
        var req = new MockHttpServletRequest();
        assertThat(api.legacyJoin(user(a), new ChatTransferController.JoinRequest(s.code()), req).data().senderId()).isEqualTo(a);
    }
}
