package com.exiwave.trace;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.security.AuthenticatedUser;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;
import java.util.UUID;

@RestController
@Tag(name = "Security records")
public class TraceController {
    private final TraceService trace;

    public TraceController(TraceService trace) { this.trace = trace; }

    @GetMapping("/api/v1/me/logins")
    @Operation(summary = "My sign-in history (last 50): when, how, IP, city, device, location if I allowed it")
    public ApiResponse<List<TraceStore.LoginEvent>> myLogins(@AuthenticationPrincipal AuthenticatedUser me) {
        return ApiResponse.ok(trace.myLogins(me));
    }

    @PostMapping("/api/v1/me/login-location")
    @Operation(summary = "GPS for this sign-in — sent once, only when the person allowed location")
    public ApiResponse<Map<String, Boolean>> loginLocation(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody TraceService.LoginLocation req) {
        return ApiResponse.ok(Map.of("saved", trace.setLoginLocation(me, req)));
    }

    @GetMapping("/api/v1/me/private-details")
    @Operation(summary = "My address (never shown to other users)")
    public ApiResponse<TraceStore.PrivateDetails> myDetails(@AuthenticationPrincipal AuthenticatedUser me) {
        return ApiResponse.ok(trace.myDetails(me));
    }

    @PutMapping("/api/v1/me/private-details")
    @Operation(summary = "Save my address")
    public ApiResponse<TraceStore.PrivateDetails> saveDetails(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody TraceService.DetailsRequest req) {
        return ApiResponse.ok(trace.saveMyDetails(me, req));
    }

    @PostMapping("/api/v1/forwards")
    @Operation(summary = "Before sending a forwarded message: record its origin (no content) and get the origin id to put inside it")
    public ApiResponse<TraceService.ForwardResult> forward(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody TraceService.ForwardRequest req) {
        return ApiResponse.ok(trace.recordForward(me, req));
    }

    @GetMapping("/api/v1/admin/people/{userId}/data")
    @Operation(summary = "Super admin: a person's phone, address, devices, sign-ins (IP, city, GPS) — reason required, audited")
    public ApiResponse<TraceService.PersonData> personData(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID userId, @RequestParam String reason) {
        return ApiResponse.ok(trace.personData(me, userId, reason));
    }

    @GetMapping("/api/v1/admin/forwards/{originId}")
    @Operation(summary = "Super admin: who first sent a forwarded message and how it spread — reason required, audited")
    public ApiResponse<TraceService.OriginTrace> forwardTrace(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID originId, @RequestParam String reason) {
        return ApiResponse.ok(trace.forwardTrace(me, originId, reason));
    }
}
