package com.exiwave.transfer;

import com.exiwave.common.config.ExiWaveProperties;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.groups.GroupMembershipQuery;
import com.exiwave.privacy.CommunicationAuthorizationService;
import io.micrometer.core.instrument.MeterRegistry;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.net.URI;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

/**
 * QA TC-151 (30 Nov): status videos above the 25 MiB relay go straight to private storage in parts.
 * The service is exercised against an in-memory fake of the storage (multipart semantics included).
 */
class TransferLargeTest {
    private static final long RELAY = 25L * 1024 * 1024;
    private static final long PART = 8L * 1024 * 1024;
    private static final long LARGE_MAX = 50L * 1024 * 1024;

    /** In-memory S3: multipart uploads, objects, presigned URLs as markers. */
    static class FakeStore implements LargeObjectStore {
        final Map<String, Long> objects = new HashMap<>();
        final Map<String, String> openUploads = new HashMap<>(); // uploadId -> key
        final List<String> aborted = new ArrayList<>();
        long completeSize = -1; // what the assembled object will be
        int n;
        public boolean enabled() { return true; }
        public long partSize() { return PART; }
        public long maxBytes() { return LARGE_MAX; }
        public String startMultipart(String key) { String id = "up-" + (++n); openUploads.put(id, key); return id; }
        public URI presignPart(String key, String uploadId, int partNumber, Duration ttl) {
            assertThat(ttl).isLessThanOrEqualTo(Duration.ofHours(1));
            return URI.create("https://bucket.example/" + key + "?part=" + partNumber + "&upload=" + uploadId + "&sig=x");
        }
        public void completeMultipart(String key, String uploadId, List<Part> parts) {
            assertThat(openUploads.remove(uploadId)).isEqualTo(key);
            objects.put(key, completeSize);
        }
        public void abortMultipart(String key, String uploadId) { if (uploadId != null && openUploads.remove(uploadId) != null) aborted.add(uploadId); }
        public long size(String key) { return objects.getOrDefault(key, -1L); }
        public URI presignGet(String key, Duration ttl) { return URI.create("https://bucket.example/" + key + "?get&sig=y"); }
        public InputStream open(String key) { return new ByteArrayInputStream(new byte[] {1, 2, 3}); }
        public void delete(String key) { objects.remove(key); }
    }

    final Map<UUID, TransferSession> db = new HashMap<>();
    TransferRepositories.Sessions sessions = mock(TransferRepositories.Sessions.class);
    TransferBlobStore blobs = mock(TransferBlobStore.class);
    StatusMediaAccess statusAccess = mock(StatusMediaAccess.class);
    ExiWaveProperties props = mock(ExiWaveProperties.class);
    FakeStore store = new FakeStore();
    TransferService service;
    final UUID me = UUID.randomUUID();
    AuthenticatedUser principal = new AuthenticatedUser(me, UUID.randomUUID(), UUID.randomUUID());
    final Clock clock = Clock.fixed(Instant.parse("2026-11-30T10:00:00Z"), ZoneOffset.UTC);

    @BeforeEach
    void setUp() {
        when(props.transfer()).thenReturn(new ExiWaveProperties.Transfer(RELAY, Duration.ofHours(24), List.of("application/octet-stream", "image/jpeg")));
        when(sessions.save(any(TransferSession.class))).thenAnswer(inv -> { TransferSession s = inv.getArgument(0); db.put(s.getId(), s); return s; });
        when(sessions.findById(any())).thenAnswer(inv -> Optional.ofNullable(db.get((UUID) inv.getArgument(0))));
        service = new TransferService(sessions, blobs, mock(CommunicationAuthorizationService.class), mock(GroupMembershipQuery.class),
                mock(RateLimiter.class), props, clock, mock(MeterRegistry.class, RETURNS_DEEP_STUBS), statusAccess);
        service.setLargeObjectStore(store);
    }

    private TransferService.TransferView createStatus(long size) {
        return service.create(principal, new TransferService.CreateTransfer(null, null, "status.bin", "application/octet-stream", size, null, "status"));
    }

    @Test
    void limits_reportRelayAndStatusVideoCaps() {
        assertThat(service.limits()).isEqualTo(new TransferService.Limits(RELAY, LARGE_MAX, PART));
        service.setLargeObjectStore(LargeObjectStore.DISABLED);
        assertThat(service.limits().statusVideoMaxBytes()).isEqualTo(RELAY);   // storage off: the app keeps compressing to 25 MiB
    }

    @Test
    void bigStatusVideo_goesToStorage_smallOneStaysInTheRelay() {
        var big = createStatus(30L * 1024 * 1024);
        assertThat(big.storage()).isEqualTo("s3");
        assertThat(big.largeMaxBytes()).isEqualTo(LARGE_MAX);
        var small = createStatus(1024);
        assertThat(small.storage()).isEqualTo("relay");
    }

    @Test
    void limitsStillApply_chatAttachmentsAndOversizedVideos() {
        assertThatThrownBy(() -> createStatus(LARGE_MAX + 1))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.code()).isEqualTo(ErrorCode.PAYLOAD_TOO_LARGE));
        // Chat attachments keep the relay limit (only status media may use storage).
        assertThatThrownBy(() -> service.create(principal, new TransferService.CreateTransfer(UUID.randomUUID(), null, "a.bin", "application/octet-stream", RELAY + 1, null)))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.code()).isEqualTo(ErrorCode.PAYLOAD_TOO_LARGE));
        // Storage off: a status video above the relay limit is refused (the app compresses instead).
        service.setLargeObjectStore(LargeObjectStore.DISABLED);
        assertThatThrownBy(() -> createStatus(RELAY + 1)).isInstanceOf(ApiException.class);
    }

    @Test
    void partPlan_coversEveryByteOnce_andCompleteMakesItReady() {
        long size = 30L * 1024 * 1024 + 123;
        var v = createStatus(size);
        var plan = service.startLarge(principal, v.id());
        assertThat(plan.parts()).hasSize(4);                                     // 8 + 8 + 8 + 6 MiB (+123 B)
        long covered = 0;
        for (var p : plan.parts()) { assertThat(p.offset()).isEqualTo(covered); covered += p.length(); }
        assertThat(covered).isEqualTo(size);
        assertThat(plan.parts().get(0).url()).startsWith("https://bucket.example/transfers/" + v.id());
        assertThat(plan.urlsExpireAt()).isEqualTo(clock.instant().plus(Duration.ofMinutes(60)));
        // A raw-body upload is refused for a large transfer.
        assertThatThrownBy(() -> service.upload(principal, v.id(), new byte[10])).isInstanceOf(ApiException.class);

        store.completeSize = size;
        var done = service.completeLarge(principal, v.id(), new TransferService.CompleteLarge(
                plan.parts().stream().map(p -> new TransferService.PartDone(p.partNumber(), "etag" + p.partNumber())).toList()));
        assertThat(done.state()).isEqualTo("READY");
        assertThat(done.receivedSize()).isEqualTo(size);
        assertThat(store.objects).containsKey("transfers/" + v.id());
    }

    @Test
    void complete_rejectsMissingOrDuplicateParts_andWrongSize() {
        var v = createStatus(30L * 1024 * 1024);
        var plan = service.startLarge(principal, v.id());
        assertThatThrownBy(() -> service.completeLarge(principal, v.id(), new TransferService.CompleteLarge(List.of(new TransferService.PartDone(1, "e")))))
                .isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> service.completeLarge(principal, v.id(), new TransferService.CompleteLarge(List.of(
                new TransferService.PartDone(1, "e"), new TransferService.PartDone(1, "e"), new TransferService.PartDone(2, "e"), new TransferService.PartDone(3, "e")))))
                .isInstanceOf(ApiException.class);
        store.completeSize = 5; // storage says the object is the wrong size
        assertThatThrownBy(() -> service.completeLarge(principal, v.id(), new TransferService.CompleteLarge(
                plan.parts().stream().map(p -> new TransferService.PartDone(p.partNumber(), "e")).toList()))).isInstanceOf(ApiException.class);
        assertThat(store.objects).doesNotContainKey("transfers/" + v.id());   // the bad object is removed
    }

    @Test
    void retryStartsClean_andCancelCleansUp() {
        var v = createStatus(30L * 1024 * 1024);
        service.startLarge(principal, v.id());
        service.startLarge(principal, v.id());                                  // network failed: start again
        assertThat(store.aborted).containsExactly("up-1");                       // never two open uploads
        assertThat(store.openUploads).hasSize(1);
        var cancelled = service.abortLarge(principal, v.id());
        assertThat(cancelled.state()).isEqualTo("CANCELLED");
        assertThat(store.openUploads).isEmpty();                                 // parts uploaded so far are dropped
    }

    @Test
    void onlyTheSender_canUpload_andViewersGetAShortLivedLink() {
        var v = createStatus(30L * 1024 * 1024);
        AuthenticatedUser stranger = new AuthenticatedUser(UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID());
        assertThatThrownBy(() -> service.startLarge(stranger, v.id())).isInstanceOf(ApiException.class);
        var plan = service.startLarge(principal, v.id());
        store.completeSize = v.declaredSize();
        service.completeLarge(principal, v.id(), new TransferService.CompleteLarge(plan.parts().stream().map(p -> new TransferService.PartDone(p.partNumber(), "e")).toList()));
        // Not pinned to a status the stranger may see: no link.
        assertThatThrownBy(() -> service.downloadLink(stranger, v.id())).isInstanceOf(ApiException.class);
        var link = service.downloadLink(principal, v.id());
        assertThat(link.url()).contains("transfers/" + v.id());
        assertThat(link.expiresAt()).isEqualTo(clock.instant().plus(Duration.ofMinutes(10)));
        // Old app versions: /content streams it.
        var d = service.download(principal, v.id());
        assertThat(d.stream()).isNotNull();
        assertThat(d.size()).isEqualTo(v.declaredSize());
    }

    @Test
    void statusExpiry_deletesTheStoredObject() {
        var v = createStatus(30L * 1024 * 1024);
        var plan = service.startLarge(principal, v.id());
        store.completeSize = v.declaredSize();
        service.completeLarge(principal, v.id(), new TransferService.CompleteLarge(plan.parts().stream().map(p -> new TransferService.PartDone(p.partNumber(), "e")).toList()));
        UUID statusId = UUID.randomUUID();
        when(sessions.findByStatusIdIn(List.of(statusId))).thenReturn(List.of(db.get(v.id())));
        service.pinToStatus(me, v.id(), statusId, clock.instant().plus(Duration.ofHours(24)));
        assertThat(service.releaseStatusMedia(List.of(statusId))).isEqualTo(1);
        assertThat(store.objects).isEmpty();
    }

    @Test
    void relayTransfers_haveNoLink() {
        var v = createStatus(10);
        service.upload(principal, v.id(), new byte[10]);
        assertThat(service.downloadLink(principal, v.id()).url()).isNull();
    }

    @Test
    void partCount() {
        assertThat(LargeObjectStore.partCount(1, PART)).isEqualTo(1);
        assertThat(LargeObjectStore.partCount(PART, PART)).isEqualTo(1);
        assertThat(LargeObjectStore.partCount(PART + 1, PART)).isEqualTo(2);
        assertThat(LargeObjectStore.partCount(0, PART)).isEqualTo(0);
    }
}
