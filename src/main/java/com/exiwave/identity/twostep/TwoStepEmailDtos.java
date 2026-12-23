package com.exiwave.identity.twostep;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import java.util.UUID;

/** 22 Dec: two-step verification recovery email. */
public final class TwoStepEmailDtos {
    private TwoStepEmailDtos() {}

    /** Your recovery email (full: it's yours), one waiting for its code, and whether email can be sent at all. */
    public record EmailState(String email, String pendingEmail, boolean available) {}
    public record SetEmail(@NotBlank @Size(max = 254) String email) {}
    public record VerifyEmail(@NotBlank @Pattern(regexp = "\\d{4,8}") String code) {}
    /** A code went out by email. */
    public record EmailSent(String maskedEmail, int codeLength, long expiresInSeconds, long resendAfterSeconds, boolean delivered) {}
    /** Signed out, on a new phone: email a code to the account's recovery email. */
    public record ForgotByEmail(@NotNull UUID challengeId) {}
    public record ForgotByEmailVerify(@NotNull UUID challengeId, @NotBlank @Pattern(regexp = "\\d{4,8}") String code) {}
}
