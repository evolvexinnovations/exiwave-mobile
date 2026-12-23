package com.exiwave.identity.twostep;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.identity.AuthController;
import com.exiwave.identity.dto.AuthDtos.AuthResponse;
import com.exiwave.identity.twostep.TwoStepEmailDtos.*;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

/** 22 Dec: the two-step verification recovery email (see {@link TwoStepEmailService}). */
@RestController
@RequestMapping("/api/v1/auth/two-step")
@Tag(name = "Auth", description = "Two-step verification recovery email")
public class TwoStepEmailController {
    private final TwoStepEmailService service;

    public TwoStepEmailController(TwoStepEmailService service) {
        this.service = service;
    }

    @GetMapping("/email")
    @Operation(summary = "Your two-step recovery email (and one waiting for its code)")
    public ApiResponse<EmailState> email(@AuthenticationPrincipal AuthenticatedUser me) {
        return ApiResponse.ok(service.state(me));
    }

    @PostMapping("/email/request")
    @Operation(summary = "Add or change the recovery email: emails a code to the new address")
    public ApiResponse<EmailSent> requestEmail(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody SetEmail req) {
        return ApiResponse.ok(service.requestSet(me, req.email()));
    }

    @PostMapping("/email/verify")
    @Operation(summary = "With the emailed code, the new address becomes the recovery email")
    public ApiResponse<EmailState> verifyEmail(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody VerifyEmail req) {
        return ApiResponse.ok(service.verifySet(me, req.code()));
    }

    @DeleteMapping("/email")
    @Operation(summary = "Remove the recovery email")
    public ApiResponse<Void> removeEmail(@AuthenticationPrincipal AuthenticatedUser me) {
        service.remove(me);
        return ApiResponse.ok();
    }

    @PostMapping("/recover/email/request")
    @Operation(summary = "Forgot PIN (signed in): email a code to the recovery email; finish with POST /auth/two-step/recover")
    public ApiResponse<EmailSent> requestRecoveryEmail(@AuthenticationPrincipal AuthenticatedUser me) {
        return ApiResponse.ok(service.requestRecovery(me));
    }

    @PostMapping("/forgot/email")
    @Operation(summary = "Forgot PIN on a new phone: email a code to the account's recovery email")
    public ApiResponse<EmailSent> forgotByEmail(@Valid @RequestBody ForgotByEmail req, HttpServletRequest http) {
        return ApiResponse.ok(service.requestSignInCode(req.challengeId(), AuthController.ipHash(http)));
    }

    @PostMapping("/forgot/email/verify")
    @Operation(summary = "With the emailed code: two-step verification is turned off and the sign-in finishes")
    public ApiResponse<AuthResponse> forgotByEmailVerify(@Valid @RequestBody ForgotByEmailVerify req, HttpServletRequest http) {
        return ApiResponse.ok(service.verifySignInCode(req.challengeId(), req.code(), AuthController.ipHash(http)));
    }
}
