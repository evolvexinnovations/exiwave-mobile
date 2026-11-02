package com.exiwave.calls;

import com.exiwave.calls.dto.CallDtos.LiveKitAccess;
import com.exiwave.common.config.ExiWaveProperties;
import io.jsonwebtoken.Claims;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import org.junit.jupiter.api.Test;

import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/** The real token builder: voice chats get a microphone-only grant; calls keep camera + screen share. */
class LiveKitGrantTest {
    private static final String SECRET = "0123456789abcdef0123456789abcdef";

    private static Claims parse(String token) {
        return Jwts.parser().verifyWith(Keys.hmacShaKeyFor(SECRET.getBytes(StandardCharsets.UTF_8))).build().parseSignedClaims(token).getPayload();
    }

    @Test
    void audioOnlyTokenMayPublishTheMicrophoneOnly() {
        Instant now = Instant.now();
        var lk = new ExiWaveProperties.Calls.LiveKit("wss://lk.example", "APIdev", SECRET, Duration.ofMinutes(30));
        LiveKitAccess a = CallService.buildLiveKitAccess(lk, now, "vchat-g1", "user-1", CallService.AUDIO_ONLY);
        assertThat(a.url()).isEqualTo("wss://lk.example");
        assertThat(a.room()).isEqualTo("vchat-g1");
        assertThat(a.identity()).isEqualTo("user-1");
        assertThat(a.expiresAt()).isEqualTo(now.plus(Duration.ofMinutes(30)));
        Claims c = parse(a.token());
        assertThat(c.getIssuer()).isEqualTo("APIdev");
        assertThat(c.getSubject()).isEqualTo("user-1");
        @SuppressWarnings("unchecked") Map<String, Object> video = c.get("video", Map.class);
        assertThat(video).containsEntry("room", "vchat-g1").containsEntry("roomJoin", true).containsEntry("canSubscribe", true)
                .containsEntry("canPublish", true).containsEntry("canPublishData", true);
        assertThat(video.get("canPublishSources")).isEqualTo(List.of("microphone"));
    }

    @Test
    void callTokensKeepCameraAndScreenShare_andDefaultTtlIsTwoHours() {
        Instant now = Instant.now();
        var lk = new ExiWaveProperties.Calls.LiveKit("wss://lk.example", "APIdev", SECRET, null);
        LiveKitAccess a = CallService.buildLiveKitAccess(lk, now, "gcall-1", "u", CallService.ALL_SOURCES);
        assertThat(a.expiresAt()).isEqualTo(now.plus(Duration.ofHours(2)));
        @SuppressWarnings("unchecked") Map<String, Object> video = parse(a.token()).get("video", Map.class);
        assertThat(video.get("canPublishSources")).isEqualTo(List.of("camera", "microphone", "screen_share", "screen_share_audio"));
    }
}
