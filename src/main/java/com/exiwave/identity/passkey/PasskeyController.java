package com.exiwave.identity.passkey;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.identity.AuthController;
import com.exiwave.identity.dto.AuthDtos.AuthResponse;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/auth/passkeys")
@Tag(name = "Passkeys", description = "Sign in with a passkey (WebAuthn) instead of a phone code")
public class PasskeyController {
    private final PasskeyService passkeys;

    public PasskeyController(PasskeyService passkeys) { this.passkeys = passkeys; }

    @PostMapping("/register/options")
    @Operation(summary = "Start adding a passkey to my account")
    public ApiResponse<PasskeyService.Options> registerOptions(@AuthenticationPrincipal AuthenticatedUser me) {
        return ApiResponse.ok(passkeys.registerOptions(me));
    }

    @PostMapping("/register")
    @Operation(summary = "Finish adding a passkey (RegistrationResponseJSON)")
    public ApiResponse<PasskeyService.Registered> register(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody PasskeyService.RegisterRequest req) {
        return ApiResponse.ok(passkeys.register(me, req));
    }

    @GetMapping
    public ApiResponse<List<PasskeyService.PasskeyView>> list(@AuthenticationPrincipal AuthenticatedUser me) {
        return ApiResponse.ok(passkeys.list(me));
    }

    @DeleteMapping("/{id}")
    public ApiResponse<Void> delete(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) {
        passkeys.delete(me, id);
        return ApiResponse.ok();
    }

    @PostMapping("/login/options")
    @Operation(summary = "Start a passkey sign-in (discoverable when no number is given)")
    public ApiResponse<PasskeyService.Options> loginOptions(@Valid @RequestBody(required = false) PasskeyService.LoginOptionsRequest req, HttpServletRequest http) {
        return ApiResponse.ok(passkeys.loginOptions(req, AuthController.ipHash(http)));
    }

    @PostMapping("/login")
    @Operation(summary = "Finish a passkey sign-in (AuthenticationResponseJSON); same result as /auth/otp/verify")
    public ApiResponse<AuthResponse> login(@Valid @RequestBody PasskeyService.LoginRequest req, HttpServletRequest http) {
        return ApiResponse.ok(passkeys.login(req, AuthController.ipHash(http)));
    }
}
