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
    /** Most members whose presence one call returns (big groups: the header / member list only need the first few). */
    static final int GROUP_PRESENCE_MAX = 300;

    private final PresencePrivacyService service;
    private final com.exiwave.groups.GroupMembershipQuery groups;
    private final com.exiwave.common.ratelimit.RateLimiter rateLimiter;

    public PresenceController(PresencePrivacyService service, com.exiwave.groups.GroupMembershipQuery groups, com.exiwave.common.ratelimit.RateLimiter rateLimiter) {
        this.service = service;
        this.groups = groups;
        this.rateLimiter = rateLimiter;
    }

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

    /**
     * 15 Dec (owner): online / last seen in groups. For every other member: what this member's own presence privacy
     * lets the viewer see - exactly the same rule as a 1:1 chat (being in the same group doesn't reveal more).
     * Hidden values come back as null. Members only.
     */
    @GetMapping("/groups/{groupId}/presence")
    public ApiResponse<List<PresenceView>> groupPresence(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID groupId) {
        if (!groups.isMember(groupId, me.userId())) throw com.exiwave.common.error.ApiException.notFound("Group");
        rateLimiter.check("presence:group:" + me.userId(), 240, java.time.Duration.ofMinutes(10));
        return ApiResponse.ok(groups.memberIds(groupId).stream()
                .filter(id -> !id.equals(me.userId()))
                .limit(GROUP_PRESENCE_MAX)
                .map(id -> service.presenceOf(me, id))
                .toList());
    }
}
