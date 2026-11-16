package com.exiwave.identity;

import com.exiwave.common.crypto.Hashing;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.identity.DeviceLinkService.ApproveRequest;
import com.exiwave.identity.DeviceLinkService.ClaimRequest;
import com.exiwave.identity.DeviceLinkService.ClaimResult;
import com.exiwave.identity.dto.AuthDtos.AuthResponse;
import com.exiwave.identity.dto.AuthDtos.DeviceInfo;
import org.mockito.ArgumentCaptor;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class DeviceLinkServiceTest {
    @Mock DeviceLinkRepository links;
    @Mock AuthService auth;
    @Mock RateLimiter rateLimiter;
    private final Clock clock = Clock.fixed(Instant.parse("2026-10-22T04:00:00Z"), ZoneOffset.UTC);
    private DeviceLinkService service;

    private final AuthenticatedUser me = new AuthenticatedUser(UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID());

    @BeforeEach
    void setUp() {
        service = new DeviceLinkService(links, auth, rateLimiter, clock);
        when(links.save(any(DeviceLink.class))).thenAnswer(i -> i.getArgument(0));
    }

    private DeviceLink link(String nonce, String claim, Instant expiresAt) {
        return new DeviceLink("CODE2345", Hashing.sha256Hex(nonce), Hashing.sha256Hex(claim), clock.instant(), expiresAt);
    }

    private AuthResponse fakeSession() {
        return new AuthResponse("jwt-token", clock.instant().plus(Duration.ofHours(1)), "refresh-token",
                me.userId(), UUID.randomUUID(), UUID.randomUUID(), false);
    }

    @Test
    void start_createsPendingLinkWithQrAndCode() {
        var s = service.start("ip-hash");
        assertThat(s.qrPayload()).startsWith("exiwave-link:" + s.linkId() + ":");
        assertThat(s.code()).hasSize(8);
        assertThat(s.claimToken()).isNotBlank();
        verify(links).save(any(DeviceLink.class));
    }

    @Test
    void approveThenClaim_handsOverSessionOnce() {
        var l = link("nonce-xyz", "claim-abc", clock.instant().plus(Duration.ofMinutes(2)));
        when(links.findById(l.getId())).thenReturn(Optional.of(l));
        var session = fakeSession();
        when(auth.openLinkedSession(eq(me.userId()), any(), any())).thenReturn(session);

        var approved = service.approve(me, new ApproveRequest(l.getId(), "nonce-xyz", null));
        assertThat(approved.status()).isEqualTo("APPROVED");
        assertThat(l.getStatus()).isEqualTo(DeviceLink.Status.APPROVED);

        ClaimResult first = service.claim(new ClaimRequest(l.getId(), "claim-abc"));
        assertThat(first.status()).isEqualTo("APPROVED");
        assertThat(first.session().refreshToken()).isEqualTo("refresh-token");
        assertThat(first.session().userId()).isEqualTo(me.userId());
        assertThat(l.getStatus()).isEqualTo(DeviceLink.Status.CLAIMED);
        assertThat(l.getIssuedRefreshToken()).isNull(); // wiped after claim

        // A second claim must not re-issue credentials.
        assertThatThrownBy(() -> service.claim(new ClaimRequest(l.getId(), "claim-abc"))).isInstanceOf(ApiException.class);
    }

    @Test
    void approve_byCode_whenNoNonce() {
        var l = link("n", "c", clock.instant().plus(Duration.ofMinutes(2)));
        when(links.findByCode("CODE2345")).thenReturn(Optional.of(l));
        when(auth.openLinkedSession(any(), any(), any())).thenReturn(fakeSession());
        var approved = service.approve(me, new ApproveRequest(null, null, "code2345"));
        assertThat(approved.status()).isEqualTo("APPROVED");
    }

    @Test
    void approve_rejectsWrongNonce() {
        var l = link("real-nonce", "c", clock.instant().plus(Duration.ofMinutes(2)));
        when(links.findById(l.getId())).thenReturn(Optional.of(l));
        assertThatThrownBy(() -> service.approve(me, new ApproveRequest(l.getId(), "WRONG", null))).isInstanceOf(ApiException.class);
        verify(auth, never()).openLinkedSession(any(), any(), any());
    }

    @Test
    void approve_rejectsExpiredLink() {
        var l = link("n", "c", clock.instant().minus(Duration.ofMinutes(1))); // already expired
        when(links.findById(l.getId())).thenReturn(Optional.of(l));
        assertThatThrownBy(() -> service.approve(me, new ApproveRequest(l.getId(), "n", null))).isInstanceOf(ApiException.class);
        assertThat(l.getStatus()).isEqualTo(DeviceLink.Status.EXPIRED);
    }

    @Test
    void claim_returnsPendingBeforeApproval() {
        var l = link("n", "claim-abc", clock.instant().plus(Duration.ofMinutes(2)));
        when(links.findById(l.getId())).thenReturn(Optional.of(l));
        var r = service.claim(new ClaimRequest(l.getId(), "claim-abc"));
        assertThat(r.status()).isEqualTo("PENDING");
        assertThat(r.session()).isNull();
    }

    @Test
    void claim_rejectsWrongClaimToken() {
        var l = link("n", "right-claim", clock.instant().plus(Duration.ofMinutes(2)));
        when(links.findById(l.getId())).thenReturn(Optional.of(l));
        assertThatThrownBy(() -> service.claim(new ClaimRequest(l.getId(), "wrong-claim"))).isInstanceOf(ApiException.class);
    }

    @Test
    void approve_rejectsAlreadyUsedLink() {
        var l = link("n", "c", clock.instant().plus(Duration.ofMinutes(2)));
        l.approve(UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(), "r", "a", clock.instant(), clock.instant());
        when(links.findById(l.getId())).thenReturn(Optional.of(l));
        assertThatThrownBy(() -> service.approve(me, new ApproveRequest(l.getId(), "n", null))).isInstanceOf(ApiException.class);
    }

    // ---- linked web device names ----

    private static final String CHROME_WIN = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

    @Test
    void start_storesUserAgent_cutTo512() {
        var saved = ArgumentCaptor.forClass(DeviceLink.class);
        service.start("ip-hash", CHROME_WIN);
        service.start("ip-hash", "x".repeat(600));
        service.start("ip-hash");
        verify(links, times(3)).save(saved.capture());
        assertThat(saved.getAllValues().get(0).getUserAgent()).isEqualTo(CHROME_WIN);
        assertThat(saved.getAllValues().get(1).getUserAgent()).hasSize(512);
        assertThat(saved.getAllValues().get(2).getUserAgent()).isNull();
    }

    @Test
    void approve_namesTheDeviceAfterTheBrowser_forSessionAndResponse() {
        var l = new DeviceLink("CODE2345", Hashing.sha256Hex("n"), Hashing.sha256Hex("c"), clock.instant(), clock.instant().plus(Duration.ofMinutes(2)), CHROME_WIN);
        when(links.findById(l.getId())).thenReturn(Optional.of(l));
        when(auth.openLinkedSession(any(), any(), any())).thenReturn(fakeSession());
        var approved = service.approve(me, new ApproveRequest(l.getId(), "n", null));
        assertThat(approved.deviceName()).isEqualTo("Chrome on Windows");
        var info = ArgumentCaptor.forClass(DeviceInfo.class);
        verify(auth).openLinkedSession(eq(me.userId()), info.capture(), any());
        assertThat(info.getValue().name()).isEqualTo("Chrome on Windows");
        assertThat(info.getValue().platform()).isEqualTo(com.exiwave.identity.Platform.WEB);
    }

    @Test
    void approve_withoutUserAgent_fallsBackToWebBrowser() {
        var l = link("n", "c", clock.instant().plus(Duration.ofMinutes(2)));
        when(links.findById(l.getId())).thenReturn(Optional.of(l));
        when(auth.openLinkedSession(any(), any(), any())).thenReturn(fakeSession());
        assertThat(service.approve(me, new ApproveRequest(l.getId(), "n", null)).deviceName()).isEqualTo("Web browser");
        assertThat(DeviceLinkService.webDeviceName("curl/8.4.0")).isEqualTo("Web browser");
    }
}
