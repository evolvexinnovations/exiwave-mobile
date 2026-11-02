package com.exiwave.calls.voicechat;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.security.AuthenticatedUser;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.UUID;

@RestController
@RequestMapping("/api/v1/groups/{groupId}/voice-chat")
@Tag(name = "Group voice chats")
public class GroupVoiceChatController {
    private final GroupVoiceChatService service;
    public GroupVoiceChatController(GroupVoiceChatService service) { this.service = service; }

    @PostMapping
    @Operation(summary = "Start the group's voice chat (or drop into the running one) and get audio-only room access")
    public ApiResponse<GroupVoiceChatService.JoinResult> join(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID groupId) {
        return ApiResponse.ok(service.join(me, groupId));
    }

    @GetMapping
    @Operation(summary = "Whether the group's voice chat is running, and who is in it")
    public ApiResponse<GroupVoiceChatService.VoiceChatView> current(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID groupId) {
        return ApiResponse.ok(service.current(me, groupId));
    }

    @DeleteMapping("/me")
    @Operation(summary = "Leave the group's voice chat (it ends when the last person leaves)")
    public ApiResponse<GroupVoiceChatService.VoiceChatView> leave(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID groupId) {
        return ApiResponse.ok(service.leave(me, groupId));
    }
}
