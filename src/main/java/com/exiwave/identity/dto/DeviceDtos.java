package com.exiwave.identity.dto;

import com.exiwave.identity.Platform;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public final class DeviceDtos {
    private DeviceDtos() {}

    public record DeviceView(UUID id, String name, Platform platform, String appVersion, Instant createdAt,
                             Instant lastSeenAt, boolean pushEnabled, boolean current, int keyVersion) {}

    public record RenameRequest(@NotBlank @Size(max = 80) String name) {}

    public record PushTokenRequest(@NotBlank @Size(max = 255) String pushToken, @NotBlank @Size(max = 16) String provider) {}

    /** Opaque, client-defined key material (e.g. X3DH-style bundle). The server stores and serves it; it never interprets it. */
    public record PublishKeysRequest(@NotBlank @Size(max = 512) String identityKey,
                                     @NotBlank @Size(max = 1024) String signedPrekey,
                                     @Size(max = 100) List<@Size(max = 256) String> oneTimePrekeys) {}

    public record KeyBundle(UUID deviceId, String identityKey, String signedPrekey, String oneTimePrekey, int keyVersion) {}

    public record KeyBundles(UUID userId, List<KeyBundle> devices) {}
}
