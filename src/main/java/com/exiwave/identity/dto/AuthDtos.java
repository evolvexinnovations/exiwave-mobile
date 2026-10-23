package com.exiwave.identity.dto;

import com.exiwave.identity.Platform;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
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

    /** Firebase Phone Auth sign-in: the app verified the number with Firebase; we verify the ID token. */
    public record FirebaseVerify(@NotBlank @Size(max = 4096) String idToken,
                                 @NotNull @Valid DeviceInfo device,
                                 UUID deviceId) {}

    /**
     * First-time sign-up (spec §5): first/last name, email + password (primary credential),
     * age, and location. Phone is kept (hashed) for OTP-backup login. Name and location support
     * Unicode; age is numeric and bounded; the backend never trusts the client for eligibility.
     */
    public record RegisterRequest(@NotBlank @Size(max = 80) String firstName,
                                  @NotBlank @Size(max = 80) String lastName,
                                  @NotBlank @Email @Size(max = 255) String email,
                                  @NotBlank @Size(min = 8, max = 100) String password,
                                  @NotNull @Min(13) @Max(120) Integer age,
                                  @NotBlank @Size(max = 100) String country,
                                  @Size(max = 120) String stateRegion,
                                  @Size(max = 120) String city,
                                  @NotBlank @Size(max = 24) String phoneNumber,
                                  boolean marketingOptIn,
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
