package com.exiwave.calls.group;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.security.AuthenticatedUser;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.UUID;

@RestController
@RequestMapping("/api/v1")
@Tag(name = "Group calls")
public class GroupCallController {
    public record StartRequest(@NotNull @Pattern(regexp = "AUDIO|VIDEO") String media) {}

    private final GroupCallService service;
    private final GroupCallHistory history;
    public GroupCallController(GroupCallService service, GroupCallHistory history) { this.service = service; this.history = history; }

    @GetMapping("/group-calls/history")
    @Operation(summary = "Past and current calls in my groups (newest first), with whether I joined")
    public ApiResponse<java.util.List<GroupCallHistory.Item>> history(@AuthenticationPrincipal AuthenticatedUser me, @RequestParam(defaultValue = "50") int size) {
        return ApiResponse.ok(history.mine(me, size));
    }

    @GetMapping("/groups/{groupId}/calls")
    @Operation(summary = "This group's calls (newest first), for the call cards in the group chat")
    public ApiResponse<java.util.List<GroupCallHistory.Item>> groupHistory(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID groupId,
                                                                          @RequestParam(defaultValue = "50") int size) {
        return ApiResponse.ok(history.forGroup(me, groupId, size));
    }

    @PostMapping("/groups/{groupId}/call")
    @Operation(summary = "Start the group's call (or join the active one) and get LiveKit access")
    public ApiResponse<GroupCallService.JoinResult> start(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID groupId, @Valid @RequestBody StartRequest req) {
        return ApiResponse.ok(service.start(me, groupId, req.media()));
    }

    @GetMapping("/groups/{groupId}/call")
    @Operation(summary = "The group's active call, if any")
    public ApiResponse<GroupCallService.GroupCallView> current(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID groupId) {
        return ApiResponse.ok(service.current(me, groupId).orElse(null));
    }

    @PostMapping("/group-calls/{callId}/join")
    public ApiResponse<GroupCallService.JoinResult> join(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID callId) {
        return ApiResponse.ok(service.join(me, callId));
    }

    @PostMapping("/group-calls/{callId}/leave")
    public ApiResponse<GroupCallService.GroupCallView> leave(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID callId) {
        return ApiResponse.ok(service.leave(me, callId));
    }

    @PostMapping("/group-calls/{callId}/end")
    public ApiResponse<GroupCallService.GroupCallView> end(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID callId) {
        return ApiResponse.ok(service.endForAll(me, callId));
    }

    @GetMapping("/group-calls/{callId}")
    public ApiResponse<GroupCallService.GroupCallView> get(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID callId) {
        return ApiResponse.ok(service.get(me, callId));
    }
}
