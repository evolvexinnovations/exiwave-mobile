package com.exiwave.presence;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.presence.PresencePrivacyService.*;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1")
@Tag(name = "Presence privacy")
public class PresenceController {
    private final PresencePrivacyService service;

    public PresenceController(PresencePrivacyService service) { this.service = service; }

    public record ExceptionsRequest(@NotNull @Size(max = 500) List<UUID> userIds) {}

    @GetMapping("/privacy/presence")
    public ApiResponse<PresenceSettingsView> mine(@AuthenticationPrincipal AuthenticatedUser me) { return ApiResponse.ok(service.mine(me)); }

    @PatchMapping("/privacy/presence")
    public ApiResponse<PresenceSettingsView> update(@AuthenticationPrincipal AuthenticatedUser me, @RequestBody UpdatePresenceSettings req) {
        return ApiResponse.ok(service.update(me, req));
    }

    @PutMapping("/privacy/presence/except")
    public ApiResponse<PresenceSettingsView> except(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody ExceptionsRequest req) {
        return ApiResponse.ok(service.setExceptions(me, req.userIds()));
    }

    @GetMapping("/presence/{userId}")
    public ApiResponse<PresenceView> presence(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID userId) {
        return ApiResponse.ok(service.presenceOf(me, userId));
    }
}
