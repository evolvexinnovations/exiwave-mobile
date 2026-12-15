package com.exiwave.verification;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.security.AuthenticatedUser;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;
import java.util.UUID;

/** Admin Console → ExiWave App → Verification. Every method is SUPER_ADMIN-only, checked in the service. */
@RestController
@RequestMapping("/api/v1/admin/app/verification")
@Tag(name = "ExiWave App admin")
public class VerificationAdminController {
    private final AccountVerificationService verification;

    public VerificationAdminController(AccountVerificationService verification) { this.verification = verification; }

    public record Verify(String verificationType, String reason) {}
    public record Revoke(String reason) {}

    @GetMapping("/accounts")
    @Operation(summary = "Super admin: search people and business accounts; filter = all | verified | unverified | revoked; accountType = PERSON | BUSINESS")
    public ApiResponse<AccountVerificationService.Page> search(@AuthenticationPrincipal AuthenticatedUser me,
                                                               @RequestParam(required = false) String q,
                                                               @RequestParam(defaultValue = "all") String filter,
                                                               @RequestParam(required = false) String accountType,
                                                               @RequestParam(defaultValue = "0") int page) {
        return ApiResponse.ok(verification.search(me, q, filter, accountType, page));
    }

    @GetMapping("/accounts/{userId}/history")
    @Operation(summary = "Super admin: every grant and revoke for one account, newest first")
    public ApiResponse<List<Map<String, Object>>> history(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID userId) {
        return ApiResponse.ok(verification.history(me, userId));
    }

    @PostMapping("/accounts/{userId}/verify")
    @Operation(summary = "Super admin: give an account the blue badge (INDIVIDUAL | BUSINESS | OFFICIAL) — reason required, audited")
    public ApiResponse<Map<String, Object>> verify(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID userId, @RequestBody Verify req) {
        return ApiResponse.ok(verification.verify(me, userId, req.verificationType(), req.reason()));
    }

    @PostMapping("/accounts/{userId}/revoke")
    @Operation(summary = "Super admin: remove an account's blue badge — reason required, audited")
    public ApiResponse<Map<String, Object>> revoke(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID userId, @RequestBody Revoke req) {
        return ApiResponse.ok(verification.revoke(me, userId, req.reason()));
    }
}
