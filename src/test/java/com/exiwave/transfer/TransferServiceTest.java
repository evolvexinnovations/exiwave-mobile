package com.exiwave.transfer;

import com.exiwave.common.config.ExiWaveProperties;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.groups.GroupMembershipQuery;
import com.exiwave.privacy.CommunicationAuthorizationService;
import com.exiwave.privacy.Decision;
import io.micrometer.core.instrument.MeterRegistry;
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
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

/**
 * Unit coverage for the attachment relay lifecycle: validation on create, the single upload with
 * size/checksum guards, authorized download, and completion that frees the blob. Collaborators are
 * mocked; the metrics registry uses deep stubs so counter/summary chains are no-ops.
 */
@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class TransferServiceTest {
    private static final long MAX = 25L * 1024 * 1024;

    @Mock TransferRepositories.Sessions sessions;
    @Mock TransferBlobStore blobs;
    @Mock CommunicationAuthorizationService authz;
    @Mock GroupMembershipQuery groups;
    @Mock RateLimiter rateLimiter;
    @Mock ExiWaveProperties props;
    @Mock StatusMediaAccess statusAccess;

    private final Clock clock = Clock.fixed(Instant.parse("2026-10-21T10:00:00Z"), ZoneOffset.UTC);
    private TransferService service;

    private final UUID me = UUID.randomUUID();
    private final UUID peer = UUID.randomUUID();
    private AuthenticatedUser principal;

    @BeforeEach
    void setUp() {
        MeterRegistry metrics = mock(MeterRegistry.class, RETURNS_DEEP_STUBS);
        when(props.transfer()).thenReturn(new ExiWaveProperties.Transfer(
                MAX, Duration.ofHours(24), List.of("image/jpeg", "text/plain", "application/octet-stream")));
        when(sessions.save(any(TransferSession.class))).thenAnswer(inv -> inv.getArgument(0));
        service = new TransferService(sessions, blobs, authz, groups, rateLimiter, props, clock, metrics, statusAccess);
        principal = new AuthenticatedUser(me, UUID.randomUUID(), UUID.randomUUID());
    }

    private void allowSend() {
        when(authz.authorize(eq(me), eq(peer), any())).thenReturn(Decision.allow(true, Decision.Reason.ALLOWED, 1L));
    }

    private TransferService.CreateTransfer directReq(String name, String type, long size) {
        return new TransferService.CreateTransfer(peer, null, name, type, size, null);
    }

    // ---- create ----

    @Test
    void create_rejectsBothRecipientAndGroup() {
        var req = new TransferService.CreateTransfer(peer, UUID.randomUUID(), "a.jpg", "image/jpeg", 10, null);
        assertThatThrownBy(() -> service.create(principal, req)).isInstanceOf(ApiException.class);
    }

    @Test
    void create_rejectsNeitherRecipientNorGroup() {
        var req = new TransferService.CreateTransfer(null, null, "a.jpg", "image/jpeg", 10, null);
        assertThatThrownBy(() -> service.create(principal, req)).isInstanceOf(ApiException.class);
    }

    @Test
    void create_rejectsOversize() {
        assertThatThrownBy(() -> service.create(principal, directReq("big.jpg", "image/jpeg", MAX + 1)))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.code()).isEqualTo(ErrorCode.PAYLOAD_TOO_LARGE));
    }

    @Test
    void create_rejectsDisallowedContentType() {
        assertThatThrownBy(() -> service.create(principal, directReq("x.exe", "application/x-msdownload", 10)))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.code()).isEqualTo(ErrorCode.UNSUPPORTED_MEDIA_TYPE));
    }

    @Test
    void create_rejectsWhenNotAuthorized() {
        when(authz.authorize(eq(me), eq(peer), any())).thenReturn(Decision.deny(Decision.Reason.PERSON_DENIED, 1L));
        assertThatThrownBy(() -> service.create(principal, directReq("a.jpg", "image/jpeg", 10)))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.code()).isEqualTo(ErrorCode.COMMUNICATION_NOT_ALLOWED));
    }

    @Test
    void create_rejectsTooManyOpenSessions() {
        allowSend();
        when(sessions.countBySenderIdAndStateIn(eq(me), any())).thenReturn(50L);
        assertThatThrownBy(() -> service.create(principal, directReq("a.jpg", "image/jpeg", 10)))
                .isInstanceOf(ApiException.class);
    }

    @Test
    void create_succeeds_sanitizesName_lowercasesType_setsCreated() {
        allowSend();
        var view = service.create(principal, directReq("../../secret/Photo.JPG", "IMAGE/JPEG", 123));
        assertThat(view.state()).isEqualTo("CREATED");
        assertThat(view.fileName()).isEqualTo("Photo.JPG");
        assertThat(view.contentType()).isEqualTo("image/jpeg");
        assertThat(view.declaredSize()).isEqualTo(123);
        assertThat(view.recipientUserId()).isEqualTo(peer);
        assertThat(view.maxBytes()).isEqualTo(MAX);
        verify(sessions).save(any(TransferSession.class));
    }

    @Test
    void create_toYourself_needsNoContactAuthorization() {
        // "Message yourself" (phone test 1 Dec): photos, voice notes and files to yourself were refused.
        var view = service.create(principal, new TransferService.CreateTransfer(me, null, "note.jpg", "image/jpeg", 10, null));
        assertThat(view.state()).isEqualTo("CREATED");
        assertThat(view.recipientUserId()).isEqualTo(me);
        verify(authz, never()).authorize(any(), any(), any());
    }

    // ---- upload ----

    private TransferSession created(long declaredSize, String checksum) {
        Instant now = clock.instant();
        return new TransferSession(me, peer, null, "a.jpg", "image/jpeg", declaredSize, checksum, now, now.plus(Duration.ofHours(24)));
    }

    @Test
    void upload_rejectsSizeMismatch() {
        var s = created(10, null);
        when(sessions.findById(s.getId())).thenReturn(Optional.of(s));
        assertThatThrownBy(() -> service.upload(principal, s.getId(), new byte[9])).isInstanceOf(ApiException.class);
        verify(blobs, never()).put(any(), any());
    }

    @Test
    void upload_rejectsChecksumMismatch() {
        var s = created(4, "f".repeat(64));
        when(sessions.findById(s.getId())).thenReturn(Optional.of(s));
        assertThatThrownBy(() -> service.upload(principal, s.getId(), new byte[]{1, 2, 3, 4})).isInstanceOf(ApiException.class);
        verify(blobs, never()).put(any(), any());
    }

    @Test
    void upload_rejectsWrongSender() {
        var other = UUID.randomUUID();
        var s = new TransferSession(other, peer, null, "a.jpg", "image/jpeg", 3, null, clock.instant(), clock.instant().plus(Duration.ofHours(24)));
        when(sessions.findById(s.getId())).thenReturn(Optional.of(s));
        assertThatThrownBy(() -> service.upload(principal, s.getId(), new byte[]{1, 2, 3}))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.code()).isEqualTo(ErrorCode.RESOURCE_NOT_FOUND));
    }

    @Test
    void upload_succeeds_putsBlob_marksReady() {
        var s = created(4, null);
        when(sessions.findById(s.getId())).thenReturn(Optional.of(s));
        var view = service.upload(principal, s.getId(), new byte[]{1, 2, 3, 4});
        assertThat(view.state()).isEqualTo("READY");
        assertThat(view.receivedSize()).isEqualTo(4);
        assertThat(view.checksumSha256()).isNotBlank();
        verify(blobs).put(eq(s.getId()), any());
    }

    // ---- download ----

    @Test
    void download_rejectsWhenNotReady() {
        var s = created(4, null); // state CREATED
        when(sessions.findById(s.getId())).thenReturn(Optional.of(s));
        assertThatThrownBy(() -> service.download(principal, s.getId())).isInstanceOf(ApiException.class);
    }

    @Test
    void download_succeeds_returnsBytes_countsDownload() {
        var s = created(4, null);
        s.uploaded(4, "abc");
        when(sessions.findById(s.getId())).thenReturn(Optional.of(s));
        when(blobs.get(s.getId())).thenReturn(Optional.of(new byte[]{9, 8, 7, 6}));
        var d = service.download(principal, s.getId());
        assertThat(d.fileName()).isEqualTo("a.jpg");
        assertThat(d.data()).containsExactly(9, 8, 7, 6);
        assertThat(s.getDownloadCount()).isEqualTo(1);
    }

    // ---- complete ----

    @Test
    void complete_bySenderOnCreated_cancels_andDeletesBlob() {
        var s = created(4, null); // CREATED, sender = me, direct
        when(sessions.findById(s.getId())).thenReturn(Optional.of(s));
        var view = service.complete(principal, s.getId());
        assertThat(view.state()).isEqualTo("CANCELLED");
        verify(blobs).delete(s.getId());
    }

    @Test
    void complete_byRecipientOnReady_completes_andDeletesBlob() {
        var s = created(4, null);
        s.uploaded(4, "abc"); // READY
        var recipientPrincipal = new AuthenticatedUser(peer, UUID.randomUUID(), UUID.randomUUID());
        when(sessions.findById(s.getId())).thenReturn(Optional.of(s));
        var view = service.complete(recipientPrincipal, s.getId());
        assertThat(view.state()).isEqualTo("COMPLETED");
        verify(blobs).delete(s.getId());
    }

    @Test
    void complete_bySenderOnReady_completes_notCancel() {
        var s = created(4, null);
        s.uploaded(4, "abc"); // READY, sender = me, direct
        when(sessions.findById(s.getId())).thenReturn(Optional.of(s));
        var view = service.complete(principal, s.getId());
        assertThat(view.state()).isEqualTo("COMPLETED");
        verify(blobs).delete(s.getId());
    }

    // ---- create boundary & checksum ----

    @Test
    void create_allowsExactMaxSize() {
        allowSend();
        var view = service.create(principal, directReq("ok.jpg", "image/jpeg", MAX));
        assertThat(view.state()).isEqualTo("CREATED");
        assertThat(view.declaredSize()).isEqualTo(MAX);
    }

    @Test
    void create_allowsWhenJustUnderOpenSessionCap() {
        allowSend();
        when(sessions.countBySenderIdAndStateIn(eq(me), any())).thenReturn(49L);
        var view = service.create(principal, directReq("ok.jpg", "image/jpeg", 10));
        assertThat(view.state()).isEqualTo("CREATED");
    }

    @Test
    void create_storesLowercasedChecksumWhenProvided() {
        allowSend();
        String csum = "A".repeat(64);
        var req = new TransferService.CreateTransfer(peer, null, "a.jpg", "image/jpeg", 10, csum);
        var view = service.create(principal, req);
        assertThat(view.checksumSha256()).isEqualTo(csum.toLowerCase());
    }

    @Test
    void upload_acceptsMatchingProvidedChecksum() {
        byte[] data = {1, 2, 3, 4};
        var s = created(4, TransferService.sha256(data));
        when(sessions.findById(s.getId())).thenReturn(Optional.of(s));
        var view = service.upload(principal, s.getId(), data);
        assertThat(view.state()).isEqualTo("READY");
        verify(blobs).put(eq(s.getId()), any());
    }

    // ---- group transfers ----

    private TransferService.CreateTransfer groupReq(UUID groupId) {
        return new TransferService.CreateTransfer(null, groupId, "a.jpg", "image/jpeg", 10, null);
    }

    @Test
    void create_group_succeedsWhenCanPost() {
        UUID gid = UUID.randomUUID();
        when(groups.canPost(gid, me)).thenReturn(true);
        var view = service.create(principal, groupReq(gid));
        assertThat(view.state()).isEqualTo("CREATED");
        assertThat(view.groupId()).isEqualTo(gid);
        verify(authz, never()).authorize(any(), any(), any());
    }

    @Test
    void create_group_rejectedWhenCannotPost() {
        UUID gid = UUID.randomUUID();
        when(groups.canPost(gid, me)).thenReturn(false);
        assertThatThrownBy(() -> service.create(principal, groupReq(gid)))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.code()).isEqualTo(ErrorCode.PERMISSION_DENIED));
    }

    @Test
    void complete_groupTransfer_byNonSender_keepsBlob() {
        UUID gid = UUID.randomUUID();
        UUID sender = UUID.randomUUID();
        var s = new TransferSession(sender, null, gid, "a.jpg", "image/jpeg", 4, null, clock.instant(), clock.instant().plus(Duration.ofHours(24)));
        s.uploaded(4, "abc");
        when(sessions.findById(s.getId())).thenReturn(Optional.of(s));
        when(groups.isMember(gid, me)).thenReturn(true);
        var view = service.complete(principal, s.getId()); // me is a member but not the sender
        assertThat(view.state()).isEqualTo("READY");
        verify(blobs, never()).delete(any());
    }

    // ---- get / authorization ----

    @Test
    void get_returnsViewForRecipient() {
        var s = created(4, null);
        var recipientPrincipal = new AuthenticatedUser(peer, UUID.randomUUID(), UUID.randomUUID());
        when(sessions.findById(s.getId())).thenReturn(Optional.of(s));
        var view = service.get(recipientPrincipal, s.getId());
        assertThat(view.id()).isEqualTo(s.getId());
    }

    @Test
    void get_rejectsStranger() {
        var s = created(4, null); // sender = me, recipient = peer
        var stranger = new AuthenticatedUser(UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID());
        when(sessions.findById(s.getId())).thenReturn(Optional.of(s));
        when(groups.isMember(any(), any())).thenReturn(false);
        assertThatThrownBy(() -> service.get(stranger, s.getId())).isInstanceOf(ApiException.class);
    }

    @Test
    void download_rejectsWhenBlobMissing() {
        var s = created(4, null);
        s.uploaded(4, "abc"); // READY
        when(sessions.findById(s.getId())).thenReturn(Optional.of(s));
        when(blobs.get(s.getId())).thenReturn(Optional.empty());
        assertThatThrownBy(() -> service.download(principal, s.getId())).isInstanceOf(ApiException.class);
    }

    // ---- retention / erasure ----

    @Test
    void expire_marksExpiredAndCleansOldBlobs() {
        var e1 = created(4, null);
        var e2 = created(8, null);
        UUID oldId = UUID.randomUUID();
        when(sessions.findExpired(any(), any())).thenReturn(List.of(e1, e2));
        when(sessions.findFinishedBefore(any(), any())).thenReturn(List.of(oldId));
        when(sessions.deleteByIds(List.of(oldId))).thenReturn(1);
        int n = service.expire(10);
        assertThat(n).isEqualTo(3); // 2 expired + 1 removed
        assertThat(e1.getState()).isEqualTo("EXPIRED");
        assertThat(e2.getState()).isEqualTo("EXPIRED");
        verify(blobs).delete(e1.getId());
        verify(blobs).delete(e2.getId());
        verify(blobs).delete(oldId);
    }

    @Test
    void eraseUserData_deletesEveryBlobAndRow() {
        UUID a = UUID.randomUUID();
        UUID b = UUID.randomUUID();
        when(sessions.idsInvolving(me)).thenReturn(List.of(a, b));
        service.eraseUserData(me);
        verify(blobs).delete(a);
        verify(blobs).delete(b);
        verify(sessions).deleteByIds(List.of(a, b));
    }

    // ---- status media (purpose "status": no recipient, pinned to a status, audience-gated download) ----

    private TransferService.CreateTransfer statusReq(long size) {
        return new TransferService.CreateTransfer(null, null, "status.bin", "application/octet-stream", size, null, "status");
    }

    private TransferSession statusSession() {
        Instant now = clock.instant();
        var s = new TransferSession(me, null, null, "status.bin", "application/octet-stream", 4, null, now, now.plus(Duration.ofHours(24)));
        s.markStatusPurpose();
        return s;
    }

    @Test
    void statusCreate_needsNoRecipient_andSkipsPeerAuthorization() {
        var view = service.create(principal, statusReq(10));
        assertThat(view.purpose()).isEqualTo("status");
        assertThat(view.recipientUserId()).isNull();
        assertThat(view.statusId()).isNull();
        verifyNoInteractions(authz, groups);
    }

    @Test
    void statusCreate_rejectsRecipientOrGroup_andStillEnforcesSizeAndType() {
        assertThatThrownBy(() -> service.create(principal, new TransferService.CreateTransfer(peer, null, "s.bin", "application/octet-stream", 4, null, "status")))
                .isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> service.create(principal, statusReq(MAX + 1)))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.code()).isEqualTo(ErrorCode.PAYLOAD_TOO_LARGE));
        assertThatThrownBy(() -> service.create(principal, new TransferService.CreateTransfer(null, null, "x.exe", "application/x-msdownload", 4, null, "status")))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.code()).isEqualTo(ErrorCode.UNSUPPORTED_MEDIA_TYPE));
    }

    @Test
    void pinToStatus_alignsExpiryWithStatus_andBindsStatusId() {
        var s = statusSession();
        s.uploaded(4, "abc");
        when(sessions.findById(s.getId())).thenReturn(Optional.of(s));
        UUID statusId = UUID.randomUUID();
        Instant statusExpiry = clock.instant().plus(Duration.ofHours(24));
        service.pinToStatus(me, s.getId(), statusId, statusExpiry);
        assertThat(s.getStatusId()).isEqualTo(statusId);
        assertThat(s.getExpiresAt()).isEqualTo(statusExpiry);
        verify(sessions).save(s);
    }

    @Test
    void pinToStatus_rejectsNotUploaded_notOwned_notStatusPurpose_alreadyPinned() {
        UUID statusId = UUID.randomUUID();
        Instant exp = clock.instant().plus(Duration.ofHours(24));

        var notUploaded = statusSession();                    // CREATED
        when(sessions.findById(notUploaded.getId())).thenReturn(Optional.of(notUploaded));
        assertThatThrownBy(() -> service.pinToStatus(me, notUploaded.getId(), statusId, exp)).isInstanceOf(ApiException.class);

        var ready = statusSession(); ready.uploaded(4, "x");
        when(sessions.findById(ready.getId())).thenReturn(Optional.of(ready));
        assertThatThrownBy(() -> service.pinToStatus(peer, ready.getId(), statusId, exp)).isInstanceOf(ApiException.class); // not mine

        var chat = created(4, null); chat.uploaded(4, "x");   // purpose CHAT
        when(sessions.findById(chat.getId())).thenReturn(Optional.of(chat));
        assertThatThrownBy(() -> service.pinToStatus(me, chat.getId(), statusId, exp)).isInstanceOf(ApiException.class);

        var pinned = statusSession(); pinned.uploaded(4, "x"); pinned.pinToStatus(UUID.randomUUID(), exp);
        when(sessions.findById(pinned.getId())).thenReturn(Optional.of(pinned));
        assertThatThrownBy(() -> service.pinToStatus(me, pinned.getId(), statusId, exp)).isInstanceOf(ApiException.class);

        assertThatThrownBy(() -> service.pinToStatus(me, UUID.randomUUID(), statusId, exp)).isInstanceOf(ApiException.class); // unknown
        verify(sessions, never()).save(any(TransferSession.class));
    }

    @Test
    void download_ofPinnedStatusMedia_isGatedByStatusVisibility() {
        var s = statusSession();
        s.uploaded(4, "abc");
        UUID statusId = UUID.randomUUID();
        s.pinToStatus(statusId, clock.instant().plus(Duration.ofHours(24)));
        when(sessions.findById(s.getId())).thenReturn(Optional.of(s));
        when(blobs.get(s.getId())).thenReturn(Optional.of(new byte[]{1, 2, 3, 4}));
        var viewer = new AuthenticatedUser(peer, UUID.randomUUID(), UUID.randomUUID());

        when(statusAccess.canViewStatus(statusId, peer)).thenReturn(false);
        assertThatThrownBy(() -> service.download(viewer, s.getId()))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.code()).isEqualTo(ErrorCode.RESOURCE_NOT_FOUND));

        when(statusAccess.canViewStatus(statusId, peer)).thenReturn(true);
        assertThat(service.download(viewer, s.getId()).data()).containsExactly(1, 2, 3, 4);
        assertThat(service.download(principal, s.getId()).data()).containsExactly(1, 2, 3, 4); // the author always can
    }

    @Test
    void download_ofUnpinnedStatusMedia_onlyBySender() {
        var s = statusSession();
        s.uploaded(4, "abc");
        when(sessions.findById(s.getId())).thenReturn(Optional.of(s));
        var viewer = new AuthenticatedUser(peer, UUID.randomUUID(), UUID.randomUUID());
        assertThatThrownBy(() -> service.download(viewer, s.getId())).isInstanceOf(ApiException.class);
        verifyNoInteractions(statusAccess);
    }

    @Test
    void complete_byViewerOnStatusMedia_isNoOp_bySenderFreesBlob() {
        var s = statusSession();
        s.uploaded(4, "abc");
        UUID statusId = UUID.randomUUID();
        s.pinToStatus(statusId, clock.instant().plus(Duration.ofHours(24)));
        when(sessions.findById(s.getId())).thenReturn(Optional.of(s));
        when(statusAccess.canViewStatus(statusId, peer)).thenReturn(true);
        service.complete(new AuthenticatedUser(peer, UUID.randomUUID(), UUID.randomUUID()), s.getId());
        assertThat(s.getState()).isEqualTo("READY");
        verify(blobs, never()).delete(any());
        service.complete(principal, s.getId());
        assertThat(s.getState()).isEqualTo("COMPLETED");
        verify(blobs).delete(s.getId());
    }

    @Test
    void releaseStatusMedia_deletesBlobs_andExpiresSessions() {
        var a = statusSession(); a.uploaded(4, "x");
        var b = statusSession(); b.uploaded(4, "y"); b.complete(clock.instant());
        List<UUID> ids = List.of(UUID.randomUUID());
        when(sessions.findByStatusIdIn(ids)).thenReturn(List.of(a, b));
        assertThat(service.releaseStatusMedia(ids)).isEqualTo(2);
        verify(blobs).delete(a.getId());
        verify(blobs).delete(b.getId());
        assertThat(a.getState()).isEqualTo("EXPIRED");
        assertThat(b.getState()).isEqualTo("COMPLETED");
        assertThat(service.releaseStatusMedia(List.of())).isZero();
    }
}
