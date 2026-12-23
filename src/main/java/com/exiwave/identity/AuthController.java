package com.exiwave.identity;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.crypto.Hashing;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.identity.dto.AuthDtos.*;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.UUID;

@RestController
@RequestMapping("/api/v1/auth")
@Tag(name = "Auth", description = "Phone + OTP sign-in, token refresh, sessions")
public class AuthController {
    private final AuthService auth;

    public AuthController(AuthService auth) {
        this.auth = auth;
    }

    @PostMapping("/register")
    @Operation(summary = "First-time sign-up with name, email, password, address and phone; opens a device session")
    public ApiResponse<AuthResponse> register(@Valid @RequestBody RegisterRequest req, HttpServletRequest http) {
        return ApiResponse.ok(auth.register(req, ipHash(http)));
    }

    @PostMapping("/password/login")
    @Operation(summary = "Returning login with email (or phone) + password")
    public ApiResponse<AuthResponse> passwordLogin(@Valid @RequestBody PasswordLogin req, HttpServletRequest http) {
        return ApiResponse.ok(auth.passwordLogin(req, ipHash(http)));
    }

    @PostMapping("/otp/request")
    @Operation(summary = "Send a one-time code to a phone number (same response whether or not an account exists)")
    public ApiResponse<OtpRequested> requestOtp(@Valid @RequestBody OtpRequest req, HttpServletRequest http) {
        return ApiResponse.ok(auth.requestOtp(req, ipHash(http)));
    }

    @PostMapping("/otp/verify")
    @Operation(summary = "Verify the code; creates the account on first sign-in and opens a device session")
    public ApiResponse<AuthResponse> verifyOtp(@Valid @RequestBody OtpVerify req, HttpServletRequest http) {
        return ApiResponse.ok(auth.verifyOtp(req, ipHash(http)));
    }

    @PostMapping("/firebase/verify")
    @Operation(summary = "Sign in with a Firebase Phone Auth ID token; creates the account on first sign-in and opens a device session")
    public ApiResponse<AuthResponse> verifyFirebase(@Valid @RequestBody FirebaseVerify req, HttpServletRequest http) {
        return ApiResponse.ok(auth.verifyFirebase(req, ipHash(http)));
    }

    @PostMapping("/two-step/verify")
    @Operation(summary = "Finish a sign-in on a new phone with the account's two-step PIN")
    public ApiResponse<AuthResponse> verifyTwoStep(@Valid @RequestBody TwoStepVerify req, HttpServletRequest http) {
        return ApiResponse.ok(auth.verifyTwoStep(req, ipHash(http)));
    }

    @PostMapping("/two-step/forgot")
    @Operation(summary = "Forgot the PIN: sign-in without it becomes possible after 7 days")
    public ApiResponse<TwoStepForgotResult> forgotTwoStep(@Valid @RequestBody TwoStepForgot req) {
        return ApiResponse.ok(auth.forgotTwoStep(req));
    }

    @PutMapping("/two-step")
    @Operation(summary = "Turn on or change two-step verification (6-digit PIN)")
    public ApiResponse<Void> setTwoStep(@org.springframework.security.core.annotation.AuthenticationPrincipal com.exiwave.common.security.AuthenticatedUser me, @Valid @RequestBody TwoStepSet req) {
        auth.setTwoStepPin(me, req);
        return ApiResponse.ok();
    }

    /**
     * 21 Dec (tester row 21): turning two-step verification off is no longer possible without the PIN. Older apps
     * called this with no PIN — they now get a clear "update the app" message instead of the PIN being removed.
     */
    @DeleteMapping("/two-step")
    @Operation(summary = "Refused: use POST /auth/two-step/off with the PIN, or the Forgot PIN recovery")
    public ApiResponse<Void> disableTwoStep(@org.springframework.security.core.annotation.AuthenticationPrincipal com.exiwave.common.security.AuthenticatedUser me) {
        throw com.exiwave.common.error.ApiException.badRequest("Enter your PIN to turn off two-step verification. Please update ExiWave.");
    }

    @PostMapping("/two-step/off")
    @Operation(summary = "Turn off two-step verification (needs the current PIN)")
    public ApiResponse<Void> turnOffTwoStep(@org.springframework.security.core.annotation.AuthenticationPrincipal com.exiwave.common.security.AuthenticatedUser me, @Valid @RequestBody TwoStepOff req) {
        auth.disableTwoStep(me, req);
        return ApiResponse.ok();
    }

    @PostMapping("/two-step/recover/request")
    @Operation(summary = "Forgot PIN (signed in): text a code to the account's registered number")
    public ApiResponse<TwoStepRecoverSent> requestTwoStepRecovery(@org.springframework.security.core.annotation.AuthenticationPrincipal com.exiwave.common.security.AuthenticatedUser me, HttpServletRequest http) {
        return ApiResponse.ok(auth.requestTwoStepRecovery(me, ipHash(http)));
    }

    @PostMapping("/two-step/recover")
    @Operation(summary = "Forgot PIN (signed in): with the texted code, set a new PIN (newPin) or turn two-step verification off (no newPin)")
    public ApiResponse<Void> recoverTwoStep(@org.springframework.security.core.annotation.AuthenticationPrincipal com.exiwave.common.security.AuthenticatedUser me, @Valid @RequestBody TwoStepRecover req) {
        auth.recoverTwoStep(me, req);
        return ApiResponse.ok();
    }

    @PostMapping("/two-step/check")
    @Operation(summary = "Check the PIN (the app's periodic reminder)")
    public ApiResponse<java.util.Map<String, Boolean>> checkTwoStep(@org.springframework.security.core.annotation.AuthenticationPrincipal com.exiwave.common.security.AuthenticatedUser me, @Valid @RequestBody TwoStepCheck req) {
        return ApiResponse.ok(java.util.Map.of("ok", auth.checkTwoStepPin(me, req)));
    }

    @PostMapping("/refresh")
    @Operation(summary = "Rotate the refresh token (X-Refresh-Token header) and issue a new access token")
    public ApiResponse<AuthResponse> refresh(@RequestHeader(value = "X-Refresh-Token", required = false) String refreshToken) {
        return ApiResponse.ok(auth.refresh(refreshToken));
    }

    @PostMapping("/logout")
    @Operation(summary = "Revoke the session identified by X-Refresh-Token (or the bearer session)")
    public ApiResponse<Void> logout(@RequestHeader(value = "X-Refresh-Token", required = false) String refreshToken,
                                    @AuthenticationPrincipal AuthenticatedUser me) {
        auth.logout(refreshToken, me);
        return ApiResponse.ok();
    }

    @GetMapping("/sessions")
    public ApiResponse<SessionList> sessions(@AuthenticationPrincipal AuthenticatedUser me) {
        return ApiResponse.ok(auth.listSessions(me));
    }

    @DeleteMapping("/sessions/{sessionId}")
    public ApiResponse<Void> revokeSession(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID sessionId) {
        auth.revokeSession(me, sessionId);
        return ApiResponse.ok();
    }

    @PostMapping("/sessions/revoke-others")
    public ApiResponse<Void> revokeOthers(@AuthenticationPrincipal AuthenticatedUser me) {
        auth.revokeAllSessions(me.userId(), "USER_REVOKED_OTHERS", me.sessionId());
        return ApiResponse.ok();
    }

    /** Client IP is only ever used hashed, as a rate-limit key. */
    public static String ipHash(HttpServletRequest req) {
        String ip = req.getRemoteAddr();
        return Hashing.sha256Hex(ip == null ? "unknown" : ip).substring(0, 32);
    }
}
