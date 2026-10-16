package com.exiwave.identity.dto;

import com.exiwave.identity.Platform;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public final class AuthDtos {
    private AuthDtos() {}

    public record OtpRequest(@NotBlank @Size(max = 24) String phoneNumber) {}

    public record OtpRequested(String challengeId, int codeLength, long expiresInSeconds, long resendAfterSeconds, boolean delivered) {}

    public record DeviceInfo(@Size(max = 80) String name, @NotNull Platform platform, @Size(max = 32) String appVersion) {}

    public record OtpVerify(@NotBlank @Size(max = 24) String phoneNumber,
                            @NotBlank @Pattern(regexp = "\\d{4,8}") String code,
                            @NotNull @Valid DeviceInfo device,
                            /** When re-authenticating a known device, pass its id to reuse it. */
                            UUID deviceId) {}

    /** First-time sign-up: email + password are the primary credential; phone is kept for OTP-backup login. */
    public record RegisterRequest(@NotBlank @Size(max = 80) String name,
                                  @NotBlank @Email @Size(max = 255) String email,
                                  @NotBlank @Size(min = 8, max = 100) String password,
                                  @Size(max = 300) String address,
                                  @NotBlank @Size(max = 24) String phoneNumber,
                                  @NotNull @Valid DeviceInfo device,
                                  UUID deviceId) {}

    /** Returning login with email (or phone) + password. OTP endpoints remain the backup path. */
    public record PasswordLogin(@NotBlank @Size(max = 255) String identifier,
                                @NotBlank @Size(max = 100) String password,
                                @NotNull @Valid DeviceInfo device,
                                UUID deviceId) {}

    public record AuthResponse(String token, Instant accessTokenExpiresAt, String refreshToken, UUID userId, UUID deviceId,
                               UUID sessionId, boolean newAccount) {}

    public record SessionView(UUID id, UUID deviceId, String deviceName, Platform platform, Instant createdAt,
                              Instant lastUsedAt, Instant expiresAt, boolean current) {}

    public record SessionList(List<SessionView> sessions) {}
}
