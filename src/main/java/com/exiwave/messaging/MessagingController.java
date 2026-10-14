package com.exiwave.messaging;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.identity.dto.DeviceDtos;
import com.exiwave.messaging.dto.MessagingDtos.*;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.UUID;

@RestController
@RequestMapping("/api/v1/messages")
@Tag(name = "Messages", description = "Opaque envelope transport with a bounded, expiring delivery queue")
public class MessagingController {
    private final MessagingService messaging;

    public MessagingController(MessagingService messaging) {
        this.messaging = messaging;
    }

    @PostMapping("/direct")
    @Operation(summary = "Send to one person (policy-enforced, idempotent on clientMessageId)")
    public ApiResponse<SendResult> sendDirect(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody SendDirectRequest req) {
        return ApiResponse.ok(messaging.sendDirect(me, req));
    }

    @PostMapping("/group")
    @Operation(summary = "Send to a group (membership-enforced; blocks still apply)")
    public ApiResponse<SendResult> sendGroup(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody SendGroupRequest req) {
        return ApiResponse.ok(messaging.sendGroup(me, req));
    }

    @GetMapping("/sync")
    @Operation(summary = "Pull pending envelopes for this device (oldest first)")
    public ApiResponse<SyncResponse> sync(@AuthenticationPrincipal AuthenticatedUser me, @RequestParam(defaultValue = "100") int limit) {
        return ApiResponse.ok(messaging.sync(me, limit));
    }

    @PostMapping("/ack")
    @Operation(summary = "Acknowledge DELIVERED / PERSISTED / READ for this device")
    public ApiResponse<AckResponse> ack(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody AckRequest req) {
        return ApiResponse.ok(messaging.ack(me, req));
    }

    @GetMapping("/keys/{userId}")
    @Operation(summary = "Key bundles of a user's devices (authorized like a message attempt)")
    public ApiResponse<DeviceDtos.KeyBundles> keys(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID userId) {
        return ApiResponse.ok(messaging.keyBundles(me, userId));
    }
}
