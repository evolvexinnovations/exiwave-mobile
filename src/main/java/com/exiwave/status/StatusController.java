package com.exiwave.status;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.security.AuthenticatedUser;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/status")
@Tag(name = "Status", description = "Ephemeral, audience-restricted status updates")
public class StatusController {
    private final StatusService status;

    public StatusController(StatusService status) {
        this.status = status;
    }

    @PostMapping
    public ApiResponse<StatusService.OwnStatus> create(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody StatusService.CreateStatus req) { return ApiResponse.ok(status.create(me, req)); }

    @GetMapping("/mine")
    public ApiResponse<List<StatusService.OwnStatus>> mine(@AuthenticationPrincipal AuthenticatedUser me) { return ApiResponse.ok(status.mine(me)); }

    @GetMapping("/feed")
    public ApiResponse<List<StatusService.StatusItem>> feed(@AuthenticationPrincipal AuthenticatedUser me, @RequestParam(defaultValue = "100") int limit) { return ApiResponse.ok(status.feed(me, limit)); }

    @GetMapping("/{statusId}")
    public ApiResponse<StatusService.StatusItem> view(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID statusId) { return ApiResponse.ok(status.view(me, statusId)); }

    /** Like a contact's status (idempotent; liking also marks it viewed). Not allowed on your own status. */
    @PostMapping("/{statusId}/like")
    public ApiResponse<StatusService.LikeResult> like(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID statusId) { return ApiResponse.ok(status.like(me, statusId)); }

    @DeleteMapping("/{statusId}/like")
    public ApiResponse<StatusService.LikeResult> unlike(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID statusId) { return ApiResponse.ok(status.unlike(me, statusId)); }

    @DeleteMapping("/{statusId}")
    public ApiResponse<Void> delete(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID statusId) { status.delete(me, statusId); return ApiResponse.ok(); }
}
