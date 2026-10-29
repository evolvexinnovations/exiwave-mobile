package com.exiwave.ops;

import com.exiwave.abuse.AbuseService;
import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.api.PageResponse;
import com.exiwave.identity.AccountLifecycleService;
import com.exiwave.realtime.PresenceService;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.web.bind.annotation.*;

import java.util.Map;
import java.util.UUID;

/**
 * Operator endpoints. Reachable only with the internal token (and, in production, only from the
 * private listener). Every action is audited. No endpoint here reads message content — none exists.
 */
@RestController
@RequestMapping("/internal/v1")
@Tag(name = "Internal (operators)")
public class InternalController {
    private final AccountLifecycleService lifecycle;
    private final AbuseService abuse;
    private final PresenceService presence;
    private final com.exiwave.circles.verification.CommunityVerificationService verification;

    public InternalController(AccountLifecycleService lifecycle, AbuseService abuse, PresenceService presence,
                              com.exiwave.circles.verification.CommunityVerificationService verification) {
        this.lifecycle = lifecycle;
        this.abuse = abuse;
        this.presence = presence;
        this.verification = verification;
    }

    /** Grant or remove a verification reviewer / administrator role (operators only; audited). */
    @PostMapping("/platform-roles")
    public ApiResponse<Void> platformRole(@jakarta.validation.Valid @RequestBody com.exiwave.circles.verification.VerificationDtos.GrantRole req) {
        verification.setRole(req);
        return ApiResponse.ok();
    }

    public record SuspendRequest(boolean suspended, @NotBlank @Size(max = 500) String reason) {}

    @PostMapping("/users/{userId}/suspend")
    public ApiResponse<Void> suspend(@PathVariable UUID userId, @RequestBody SuspendRequest req) {
        lifecycle.suspend(userId, req.suspended(), req.reason());
        return ApiResponse.ok();
    }

    @GetMapping("/reports")
    public ApiResponse<PageResponse<AbuseService.ReportView>> reports(@RequestParam(defaultValue = "OPEN") String state,
                                                                      @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "50") int size) {
        return ApiResponse.ok(abuse.queue(state, page, size));
    }

    @PostMapping("/reports/{id}/state")
    public ApiResponse<AbuseService.ReportView> review(@PathVariable UUID id, @RequestParam String state) {
        return ApiResponse.ok(abuse.review(id, state));
    }

    @GetMapping("/presence/{userId}")
    public ApiResponse<Map<String, Object>> presence(@PathVariable UUID userId) {
        return ApiResponse.ok(presence.describe(userId));
    }
}
