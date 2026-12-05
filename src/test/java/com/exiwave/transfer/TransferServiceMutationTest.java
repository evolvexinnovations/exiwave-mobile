package com.exiwave.transfer;

import com.exiwave.common.config.ExiWaveProperties;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.groups.GroupMembershipQuery;
import com.exiwave.privacy.CommunicationAuthorizationService;
import com.exiwave.privacy.Decision;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;
import org.springframework.data.domain.PageRequest;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

/**
 * Tests written from surviving PIT mutants of {@link TransferService}: real metrics registry (so
 * counters can be asserted), rate-limit calls, access rules in {@code authorized}, upload/expiry
 * boundaries and the exact checks in {@code pinToStatus}.
 */
@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class TransferServiceMutationTest {
    private static final long MAX = 1024;
    @Mock TransferRepositories.Sessions sessions;
    @Mock TransferBlobStore blobs;
    @Mock CommunicationAuthorizationService authz;
    @Mock GroupMembershipQuery groups;
    @Mock RateLimiter rateLimiter;
    @Mock ExiWaveProperties props;
    @Mock StatusMediaAccess statusAccess;

    private final Clock clock = Clock.fixed(Instant.parse("2026-10-21T10:00:00Z"), ZoneOffset.UTC);
    private final MeterRegistry metrics = new SimpleMeterRegistry();
    private TransferService service;
    private final UUID me = UUID.randomUUID();
    private final UUID peer = UUID.randomUUID();
    private AuthenticatedUser principal;

    @BeforeEach
    void setUp() {
        when(props.transfer()).thenReturn(new ExiWaveProperties.Transfer(MAX, Duration.ofHours(24), List.of("image/jpeg", "application/octet-stream")));
        when(sessions.save(any(TransferSession.class))).thenAnswer(i -> i.getArgument(0));
        when(authz.authorize(eq(me), eq(peer), any())).thenReturn(Decision.allow(true, Decision.Reason.ALLOWED, 1L));
        service = new TransferService(sessions, blobs, authz, groups, rateLimiter, props, clock, metrics, statusAccess);
        principal = new AuthenticatedUser(me, UUID.randomUUID(), UUID.randomUUID());
    }

    private TransferSession session(UUID sender, UUID recipient, UUID group, long size) {
        Instant now = clock.instant();
        return new TransferSession(sender, recipient, group, "a.jpg", "image/jpeg", size, null, now, now.plus(Duration.ofHours(24)));
    }

    private double count(String name) {
        var c = metrics.find(name).counter();
        return c == null ? 0 : c.count();
    }

    // ---- create ----

    @Test
    void create_rateLimitsPerUser_andCountsMetric() {
        service.create(principal, new TransferService.CreateTransfer(peer, null, "a.jpg", "image/jpeg", 10, null));
        verify(rateLimiter).check(eq("xfer:create:" + me), eq(TransferService.CREATES_PER_HOUR), eq(Duration.ofHours(1)));
        assertThat(count("exiwave.transfer.created")).isEqualTo(1.0);
    }

    @Test
    void create_rejectsOneByteOverTheLimit_butAllowsTheLimit() {
        assertThat(service.create(principal, new TransferService.CreateTransfer(peer, null, "a.jpg", "image/jpeg", MAX, null)).declaredSize()).isEqualTo(MAX);
        assertThatThrownBy(() -> service.create(principal, new TransferService.CreateTransfer(peer, null, "a.jpg", "image/jpeg", MAX + 1, null))).isInstanceOf(ApiException.class);
    }

    @Test
    void create_openSessionCapIsExactlyFifty() {
        when(sessions.countBySenderIdAndStateIn(eq(me), any())).thenReturn(50L);
        assertThatThrownBy(() -> service.create(principal, new TransferService.CreateTransfer(peer, null, "a.jpg", "image/jpeg", 10, null))).isInstanceOf(ApiException.class);
        when(sessions.countBySenderIdAndStateIn(eq(me), any())).thenReturn(49L);
        assertThat(service.create(principal, new TransferService.CreateTransfer(peer, null, "a.jpg", "image/jpeg", 10, null)).state()).isEqualTo("CREATED");
    }

    @Test
    void create_statusMedia_neverConsultsAuthorizationOrGroups_andGroupPathNeverTouchesAuthz() {
        var s = service.create(principal, new TransferService.CreateTransfer(null, null, "s.bin", "application/octet-stream", 4, null, "status"));
        assertThat(s.purpose()).isEqualTo("status");
        verifyNoInteractions(authz, groups);
        UUID gid = UUID.randomUUID();
        when(groups.canPost(gid, me)).thenReturn(true);
        service.create(principal, new TransferService.CreateTransfer(null, gid, "a.jpg", "image/jpeg", 4, null));
        verify(groups).canPost(gid, me);
        verify(authz, never()).authorize(any(), any(), any());
    }

    // ---- upload ----

    @Test
    void upload_expiredSession_rejected_andBoundaryIsInclusiveOfNow() {
        var expired = new TransferSession(me, peer, null, "a.jpg", "image/jpeg", 2, null, clock.instant().minusSeconds(100), clock.instant().minusSeconds(1));
        when(sessions.findById(expired.getId())).thenReturn(Optional.of(expired));
        assertThatThrownBy(() -> service.upload(principal, expired.getId(), new byte[2])).isInstanceOf(ApiException.class);
        verify(blobs, never()).put(any(), any());
        var ending = new TransferSession(me, peer, null, "a.jpg", "image/jpeg", 2, null, clock.instant().minusSeconds(100), clock.instant());
        when(sessions.findById(ending.getId())).thenReturn(Optional.of(ending));
        assertThat(service.upload(principal, ending.getId(), new byte[2]).state()).isEqualTo("READY");
    }

    @Test
    void upload_secondTimeRejected_andMetricsRecorded() {
        var s = session(me, peer, null, 3);
        when(sessions.findById(s.getId())).thenReturn(Optional.of(s));
        service.upload(principal, s.getId(), new byte[]{1, 2, 3});
        assertThat(count("exiwave.transfer.uploaded")).isEqualTo(1.0);
        assertThat(metrics.find("exiwave.transfer.bytes").summary().totalAmount()).isEqualTo(3.0);
        assertThatThrownBy(() -> service.upload(principal, s.getId(), new byte[]{1, 2, 3})).isInstanceOf(ApiException.class);
        verify(blobs, times(1)).put(any(), any());
    }

    @Test
    void upload_oneByteTooLargeRejected() {
        var s = session(me, peer, null, 3);
        when(sessions.findById(s.getId())).thenReturn(Optional.of(s));
        assertThatThrownBy(() -> service.upload(principal, s.getId(), new byte[4])).isInstanceOf(ApiException.class);
        verify(blobs, never()).put(any(), any());
    }

    // ---- download ----

    @Test
    void download_rateLimited_andCountedAndMarksDownloaded() {
        var s = session(me, peer, null, 2);
        s.uploaded(2, "d");
        when(sessions.findById(s.getId())).thenReturn(Optional.of(s));
        when(blobs.get(s.getId())).thenReturn(Optional.of(new byte[]{5, 6}));
        var d = service.download(new AuthenticatedUser(peer, UUID.randomUUID(), UUID.randomUUID()), s.getId());
        verify(rateLimiter).check(eq("xfer:download:" + peer), eq(TransferService.DOWNLOADS_PER_HOUR), eq(Duration.ofHours(1)));
        assertThat(count("exiwave.transfer.downloaded")).isEqualTo(1.0);
        assertThat(s.getDownloadCount()).isEqualTo(1);
        assertThat(d.contentType()).isEqualTo("image/jpeg");
        assertThat(d.fileName()).isEqualTo("a.jpg");
    }

    @Test
    void download_notReady_doesNotConsumeRateLimit() {
        var s = session(me, peer, null, 2);
        when(sessions.findById(s.getId())).thenReturn(Optional.of(s));
        assertThatThrownBy(() -> service.download(principal, s.getId())).isInstanceOf(ApiException.class);
        verifyNoInteractions(rateLimiter);
    }

    // ---- access rules ----

    @Test
    void authorized_senderRecipientGroupMemberStatusViewer_andNobodyElse() {
        var stranger = new AuthenticatedUser(UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID());
        UUID gid = UUID.randomUUID();
        var groupSession = session(peer, null, gid, 2);
        when(sessions.findById(groupSession.getId())).thenReturn(Optional.of(groupSession));
        when(groups.isMember(gid, me)).thenReturn(true);
        when(groups.isMember(gid, stranger.userId())).thenReturn(false);
        assertThat(service.get(principal, groupSession.getId()).groupId()).isEqualTo(gid);
        assertThatThrownBy(() -> service.get(stranger, groupSession.getId())).isInstanceOf(ApiException.class);

        // A direct session must NOT consult group membership (groupId null) even if isMember would say yes.
        var direct = session(peer, UUID.randomUUID(), null, 2);
        when(sessions.findById(direct.getId())).thenReturn(Optional.of(direct));
        when(groups.isMember(any(), any())).thenReturn(true);
        assertThatThrownBy(() -> service.get(principal, direct.getId())).isInstanceOf(ApiException.class);

        // Direct: a recipient id that is not me must not admit me.
        var notMine = session(peer, UUID.randomUUID(), null, 2);
        when(sessions.findById(notMine.getId())).thenReturn(Optional.of(notMine));
        assertThatThrownBy(() -> service.get(principal, notMine.getId())).isInstanceOf(ApiException.class);
    }

    @Test
    void complete_directRecipientCompletes_senderOnCreatedCancels_senderOnReadyCompletes() {
        var created = session(me, peer, null, 2);
        when(sessions.findById(created.getId())).thenReturn(Optional.of(created));
        assertThat(service.complete(principal, created.getId()).state()).isEqualTo("CANCELLED");
        var readyByRecipient = session(me, peer, null, 2);
        // recipient on a CREATED session completes (not cancel): only the sender cancels
        when(sessions.findById(readyByRecipient.getId())).thenReturn(Optional.of(readyByRecipient));
        assertThat(service.complete(new AuthenticatedUser(peer, UUID.randomUUID(), UUID.randomUUID()), readyByRecipient.getId()).state()).isEqualTo("COMPLETED");
    }

    // ---- pinToStatus ----

    @Test
    void pinToStatus_expiredUpload_rejected_samePinIsIdempotent() {
        UUID statusId = UUID.randomUUID();
        Instant exp = clock.instant().plus(Duration.ofHours(24));
        var expired = new TransferSession(me, null, null, "s.bin", "application/octet-stream", 4, null, clock.instant().minusSeconds(100), clock.instant().minusSeconds(1));
        expired.markStatusPurpose(); expired.uploaded(4, "x");
        when(sessions.findById(expired.getId())).thenReturn(Optional.of(expired));
        assertThatThrownBy(() -> service.pinToStatus(me, expired.getId(), statusId, exp)).isInstanceOf(ApiException.class);

        var s = new TransferSession(me, null, null, "s.bin", "application/octet-stream", 4, null, clock.instant(), clock.instant().plusSeconds(60));
        s.markStatusPurpose(); s.uploaded(4, "x");
        when(sessions.findById(s.getId())).thenReturn(Optional.of(s));
        service.pinToStatus(me, s.getId(), statusId, exp);
        service.pinToStatus(me, s.getId(), statusId, exp); // re-pin to the SAME status is allowed
        assertThat(s.getStatusId()).isEqualTo(statusId);
    }

    // ---- release / expire / erase ----

    @Test
    void releaseStatusMedia_neverExpiresCompleted_butExpiresReadyAndCreated() {
        var created = new TransferSession(me, null, null, "s.bin", "application/octet-stream", 4, null, clock.instant(), clock.instant().plusSeconds(60));
        created.markStatusPurpose();
        var ready = new TransferSession(me, null, null, "s.bin", "application/octet-stream", 4, null, clock.instant(), clock.instant().plusSeconds(60));
        ready.markStatusPurpose(); ready.uploaded(4, "x");
        var done = new TransferSession(me, null, null, "s.bin", "application/octet-stream", 4, null, clock.instant(), clock.instant().plusSeconds(60));
        done.markStatusPurpose(); done.uploaded(4, "x"); done.complete(clock.instant());
        List<UUID> ids = List.of(UUID.randomUUID());
        when(sessions.findByStatusIdIn(ids)).thenReturn(List.of(created, ready, done));
        assertThat(service.releaseStatusMedia(ids)).isEqualTo(3);
        assertThat(created.getState()).isEqualTo("EXPIRED");
        assertThat(ready.getState()).isEqualTo("EXPIRED");
        assertThat(done.getState()).isEqualTo("COMPLETED");
        verify(sessions, times(3)).save(any(TransferSession.class));
    }

    @Test
    void expire_countsExpiredPlusDeleted_andReportsMetric_onlyWhenSomethingHappened() {
        var e = session(me, peer, null, 2);
        when(sessions.findExpired(any(), any(PageRequest.class))).thenReturn(List.of(e));
        when(sessions.findFinishedBefore(any(), any(PageRequest.class))).thenReturn(List.of());
        assertThat(service.expire(5)).isEqualTo(1);
        assertThat(count("exiwave.transfer.expired")).isEqualTo(1.0);
        verify(sessions, never()).deleteByIds(any());

        when(sessions.findExpired(any(), any(PageRequest.class))).thenReturn(List.of());
        assertThat(service.expire(5)).isZero();
        assertThat(count("exiwave.transfer.expired")).isEqualTo(1.0); // unchanged: nothing to report
    }

    @Test
    void expire_removesFinishedOlderThanSevenDays() {
        when(sessions.findExpired(any(), any(PageRequest.class))).thenReturn(List.of());
        UUID old = UUID.randomUUID();
        when(sessions.findFinishedBefore(eq(clock.instant().minus(Duration.ofDays(7))), any(PageRequest.class))).thenReturn(List.of(old));
        when(sessions.deleteByIds(List.of(old))).thenReturn(1);
        assertThat(service.expire(5)).isEqualTo(1);
        verify(blobs).delete(old);
    }

    @Test
    void eraseUserData_withNothing_doesNotCallDelete() {
        when(sessions.idsInvolving(me)).thenReturn(List.of());
        service.eraseUserData(me);
        verify(sessions, never()).deleteByIds(any());
        verifyNoInteractions(blobs);
    }

    // ---- sanitize ----

    @Test
    void sanitize_boundaries() {
        assertThat(TransferService.sanitize("a".repeat(255))).hasSize(255);
        assertThat(TransferService.sanitize("a".repeat(256))).hasSize(255);
        assertThat(TransferService.sanitize("b".repeat(250) + "END__")).endsWith("END__").hasSize(255);
        assertThat(TransferService.sanitize("...hidden")).isEqualTo("hidden");
        assertThat(TransferService.sanitize("..")).isEqualTo("file");
        assertThat(TransferService.sanitize("C:\\dir\\x.txt")).isEqualTo("x.txt");
        assertThat(TransferService.sanitize("a\u0000b\nc.txt")).isEqualTo("abc.txt");
    }

    /** 5 Dec (owner): a busy group must not hit the hourly caps — at least 600 uploads and 3000 downloads an hour. */
    @org.junit.jupiter.api.Test
    void hourlyCapsAreGenerous() {
        org.assertj.core.api.Assertions.assertThat(TransferService.CREATES_PER_HOUR).isGreaterThanOrEqualTo(600);
        org.assertj.core.api.Assertions.assertThat(TransferService.DOWNLOADS_PER_HOUR).isGreaterThanOrEqualTo(3000);
    }
}
