package com.exiwave.identity;

import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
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
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class AvatarServiceTest {
    @Mock UserAvatarRepository avatars;
    @Mock UserRepository users;
    @Mock ProfilePrivacyService privacy;
    private final Clock clock = Clock.fixed(Instant.parse("2026-10-21T13:00:00Z"), ZoneOffset.UTC);
    private AvatarService service;

    private User user;
    private AuthenticatedUser me;

    @BeforeEach
    void setUp() {
        service = new AvatarService(avatars, users, privacy, clock);
        user = new User("hash", "IN", clock.instant());
        me = new AuthenticatedUser(user.getId(), UUID.randomUUID(), UUID.randomUUID());
        when(users.findById(user.getId())).thenReturn(Optional.of(user));
        when(users.save(any(User.class))).thenAnswer(i -> i.getArgument(0));
        when(avatars.save(any(UserAvatar.class))).thenAnswer(i -> i.getArgument(0));
        when(privacy.canSeePhoto(any(), any())).thenReturn(true);
    }

    @Test
    void setAvatar_rejectsDisallowedType() {
        assertThatThrownBy(() -> service.setAvatar(me, "image/gif", new byte[]{1, 2, 3}))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.code()).isEqualTo(ErrorCode.UNSUPPORTED_MEDIA_TYPE));
        verify(avatars, never()).save(any());
    }

    /** 23 Dec: animated GIF profile photos — a real GIF up to 2 MB is kept as-is; other types keep the 1 MB limit. */
    @Test
    void setAvatar_acceptsRealGifUpTo2MB_andKeepsTheOtherLimits() {
        byte[] gif = new byte[1_500_000];
        System.arraycopy("GIF89a".getBytes(java.nio.charset.StandardCharsets.US_ASCII), 0, gif, 0, 6);
        service.setAvatar(me, "image/gif", gif);
        verify(avatars).save(org.mockito.ArgumentMatchers.argThat(a -> "image/gif".equals(a.getContentType()) && a.getData().length == 1_500_000));

        byte[] tooBig = new byte[2_097_153];
        System.arraycopy("GIF87a".getBytes(java.nio.charset.StandardCharsets.US_ASCII), 0, tooBig, 0, 6);
        assertThatThrownBy(() -> service.setAvatar(me, "image/gif", tooBig))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.code()).isEqualTo(ErrorCode.PAYLOAD_TOO_LARGE));
        assertThatThrownBy(() -> service.setAvatar(me, "image/jpeg", new byte[1_500_000]))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.code()).isEqualTo(ErrorCode.PAYLOAD_TOO_LARGE));
        assertThat(AvatarService.isGif("GIF89a...".getBytes())).isTrue();
        assertThat(AvatarService.isGif(new byte[]{(byte) 0xFF, (byte) 0xD8, (byte) 0xFF, 0, 0, 0})).isFalse();
    }

    @Test
    void setAvatar_rejectsEmpty() {
        assertThatThrownBy(() -> service.setAvatar(me, "image/png", new byte[0])).isInstanceOf(ApiException.class);
    }

    @Test
    void setAvatar_rejectsOversize() {
        byte[] big = new byte[(int) AvatarService.MAX_BYTES + 1];
        assertThatThrownBy(() -> service.setAvatar(me, "image/png", big))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.code()).isEqualTo(ErrorCode.PAYLOAD_TOO_LARGE));
    }

    @Test
    void setAvatar_rejectsMissingUser() {
        when(users.findById(me.userId())).thenReturn(Optional.empty());
        assertThatThrownBy(() -> service.setAvatar(me, "image/png", new byte[]{1}))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.code()).isEqualTo(ErrorCode.RESOURCE_NOT_FOUND));
    }

    @Test
    void setAvatar_savesNewWhenAbsent_andStampsUser() {
        when(avatars.findById(user.getId())).thenReturn(Optional.empty());
        Instant at = service.setAvatar(me, "IMAGE/PNG", new byte[]{1, 2, 3, 4});
        assertThat(at).isEqualTo(clock.instant());
        assertThat(user.getAvatarUpdatedAt()).isEqualTo(clock.instant());
        verify(avatars).save(any(UserAvatar.class));
        verify(users).save(user);
    }

    @Test
    void setAvatar_replacesWhenPresent() {
        UserAvatar existing = new UserAvatar(user.getId(), "image/png", new byte[]{9}, Instant.parse("2020-01-01T00:00:00Z"));
        when(avatars.findById(user.getId())).thenReturn(Optional.of(existing));
        service.setAvatar(me, "image/webp", new byte[]{5, 6});
        assertThat(existing.getContentType()).isEqualTo("image/webp");
        assertThat(existing.getData()).containsExactly(5, 6);
        verify(avatars, never()).save(any());
    }

    @Test
    void getAvatar_returnsImage() {
        UUID id = UUID.randomUUID();
        when(avatars.findById(id)).thenReturn(Optional.of(new UserAvatar(id, "image/jpeg", new byte[]{7, 7}, clock.instant())));
        var img = service.getAvatar(id, UUID.randomUUID());
        assertThat(img.contentType()).isEqualTo("image/jpeg");
        assertThat(img.data()).containsExactly(7, 7);
    }

    @Test
    void getAvatar_404WhenAbsent() {
        UUID id = UUID.randomUUID();
        when(avatars.findById(id)).thenReturn(Optional.empty());
        assertThatThrownBy(() -> service.getAvatar(id, UUID.randomUUID())).isInstanceOf(ApiException.class);
    }

    @Test
    void deleteAvatar_removesRowAndClearsStamp() {
        user.markAvatar(clock.instant());
        when(avatars.existsById(user.getId())).thenReturn(true);
        service.deleteAvatar(me);
        assertThat(user.getAvatarUpdatedAt()).isNull();
        verify(avatars).deleteById(user.getId());
        verify(users).save(user);
    }

    @Test
    void eraseUserData_deletesWhenPresent() {
        UUID id = UUID.randomUUID();
        when(avatars.existsById(id)).thenReturn(true);
        service.eraseUserData(id);
        verify(avatars).deleteById(id);
    }
}
