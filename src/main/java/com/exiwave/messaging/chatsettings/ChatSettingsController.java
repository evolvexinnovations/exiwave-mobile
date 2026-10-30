package com.exiwave.messaging.chatsettings;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.security.AuthenticatedUser;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/chat-settings")
@Tag(name = "Chat settings", description = "Pin / archive / mute / favourites / unread mark / starred / clear / delete, synced across your devices")
public class ChatSettingsController {
    private final ChatSettingsService service;
    public ChatSettingsController(ChatSettingsService service) { this.service = service; }

    @GetMapping
    @Operation(summary = "All my chat settings and starred messages")
    public ApiResponse<ChatSettingsService.AllSettings> all(@AuthenticationPrincipal AuthenticatedUser me) {
        return ApiResponse.ok(service.all(me));
    }

    @PatchMapping("/{conversationKey}")
    @Operation(summary = "Change settings for one chat; my other devices get a chat-settings.updated frame")
    public ApiResponse<ChatSettingsService.ChatSettingView> update(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable String conversationKey,
                                                                   @Valid @RequestBody ChatSettingsService.Patch patch) {
        return ApiResponse.ok(service.update(me, conversationKey, patch));
    }
}
