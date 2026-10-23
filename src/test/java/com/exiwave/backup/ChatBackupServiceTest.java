package com.exiwave.backup;

import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class ChatBackupServiceTest {
    @Mock ChatBackupRepository backups;
    @Mock ChatBackupMediaRepository media;
    @Mock RateLimiter rateLimiter;
    private final Clock clock = Clock.fixed(Instant.parse("2026-10-23T09:00:00Z"), ZoneOffset.UTC);
    private ChatBackupService service;
    private AuthenticatedUser me;

    @BeforeEach
    void setUp() {
        service = new ChatBackupService(backups, media, clock, rateLimiter);
        me = new AuthenticatedUser(UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID());
        when(backups.save(any(ChatBackup.class))).thenAnswer(i -> i.getArgument(0));
        when(media.save(any(ChatBackupMedia.class))).thenAnswer(i -> i.getArgument(0));
        when(backups.findById(me.userId())).thenReturn(Optional.empty());
        when(media.countByIdUserId(me.userId())).thenReturn(0L);
        when(media.totalMediaBytes(me.userId())).thenReturn(0L);
    }

    @Test
    void info_whenAbsent_isEmpty() {
        ChatBackupService.BackupInfo info = service.info(me);
        assertThat(info.exists()).isFalse();
        assertThat(info.updatedAt()).isNull();
        assertThat(info.sizeBytes()).isZero();
        assertThat(info.mediaCount()).isZero();
        assertThat(info.mediaBytes()).isZero();
    }

    @Test
    void putManifest_thenGet_roundTrips() {
        byte[] payload = {1, 2, 3, 4, 5};
        // Capture the saved row and serve it back, as the DB would.
        when(backups.save(any(ChatBackup.class))).thenAnswer(i -> {
            ChatBackup saved = i.getArgument(0);
            when(backups.findById(me.userId())).thenReturn(Optional.of(saved));
            return saved;
        });
        ChatBackupService.BackupInfo info = service.putManifest(me, null, payload);
        assertThat(info.exists()).isTrue();
        assertThat(info.updatedAt()).isEqualTo(clock.instant());
        assertThat(info.sizeBytes()).isEqualTo(5);
        verify(rateLimiter).check(eq("backup:put:" + me.userId()), eq(60), any());

        ChatBackupService.Blob blob = service.getManifest(me);
        assertThat(blob.contentType()).isEqualTo("application/octet-stream");
        assertThat(blob.data()).containsExactly(1, 2, 3, 4, 5);
        assertThat(blob.updatedAt()).isEqualTo(clock.instant());
    }

    @Test
    void putManifest_replacesExisting() {
        ChatBackup existing = new ChatBackup(me.userId(), "application/octet-stream", new byte[]{9}, Instant.parse("2020-01-01T00:00:00Z"));
        when(backups.findById(me.userId())).thenReturn(Optional.of(existing));
        service.putManifest(me, "application/x-exiwave-backup", new byte[]{5, 6});
        assertThat(existing.getContentType()).isEqualTo("application/x-exiwave-backup");
        assertThat(existing.getData()).containsExactly(5, 6);
        assertThat(existing.getSizeBytes()).isEqualTo(2);
        verify(backups, never()).save(any());
    }

    @Test
    void putManifest_rejectsEmpty() {
        assertThatThrownBy(() -> service.putManifest(me, null, new byte[0]))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.code()).isEqualTo(ErrorCode.BAD_REQUEST));
    }

    @Test
    void putManifest_rejectsOversize() {
        byte[] big = new byte[(int) ChatBackupService.MAX_MANIFEST_BYTES + 1];
        assertThatThrownBy(() -> service.putManifest(me, null, big))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.code()).isEqualTo(ErrorCode.PAYLOAD_TOO_LARGE));
        verify(backups, never()).save(any());
    }

    @Test
    void getManifest_404WhenAbsent() {
        assertThatThrownBy(() -> service.getManifest(me))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.code()).isEqualTo(ErrorCode.RESOURCE_NOT_FOUND));
    }

    @Test
    void putMedia_rejectsBadId() {
        assertThatThrownBy(() -> service.putMedia(me, "../etc/passwd", new byte[]{1}))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.code()).isEqualTo(ErrorCode.BAD_REQUEST));
        assertThatThrownBy(() -> service.putMedia(me, "", new byte[]{1})).isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> service.putMedia(me, "a".repeat(129), new byte[]{1})).isInstanceOf(ApiException.class);
        verify(media, never()).save(any());
    }

    @Test
    void putMedia_rejectsOversize() {
        byte[] big = new byte[(int) ChatBackupService.MAX_MEDIA_BYTES + 1];
        assertThatThrownBy(() -> service.putMedia(me, "m1", big))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.code()).isEqualTo(ErrorCode.PAYLOAD_TOO_LARGE));
    }

    @Test
    void putMedia_rejectsWhenLimitReached() {
        when(media.findById(any(ChatBackupMediaId.class))).thenReturn(Optional.empty());
        when(media.countByIdUserId(me.userId())).thenReturn(ChatBackupService.MAX_MEDIA_OBJECTS);
        assertThatThrownBy(() -> service.putMedia(me, "m1", new byte[]{1}))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.code()).isEqualTo(ErrorCode.BAD_REQUEST));
        verify(media, never()).save(any());
    }

    @Test
    void putMedia_savesAndReturnsSummary() {
        when(media.findById(any(ChatBackupMediaId.class))).thenReturn(Optional.empty());
        var result = service.putMedia(me, "att_01.bin", new byte[]{1, 2, 3});
        assertThat(result).containsEntry("mediaId", "att_01.bin").containsEntry("sizeBytes", 3L);
        verify(media).save(any(ChatBackupMedia.class));
        verify(rateLimiter).check(eq("backup:media:" + me.userId()), eq(2000), any());
    }

    @Test
    void getMedia_returnsBytes_and404WhenAbsent() {
        ChatBackupMediaId key = new ChatBackupMediaId(me.userId(), "m1");
        when(media.findById(key)).thenReturn(Optional.of(new ChatBackupMedia(key, new byte[]{7, 7}, clock.instant())));
        assertThat(service.getMedia(me, "m1")).containsExactly(7, 7);
        assertThatThrownBy(() -> service.getMedia(me, "m2"))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.code()).isEqualTo(ErrorCode.RESOURCE_NOT_FOUND));
    }

    @Test
    void listMediaIds_delegates() {
        when(media.mediaIds(me.userId())).thenReturn(List.of("a", "b"));
        assertThat(service.listMediaIds(me)).containsExactly("a", "b");
    }

    @Test
    void eraseUserData_deletesManifestAndMedia() {
        when(backups.existsById(me.userId())).thenReturn(true);
        service.eraseUserData(me.userId());
        verify(backups).deleteById(me.userId());
        verify(media).deleteAllForUser(me.userId());
    }
}
