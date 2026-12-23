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
    private DisappearingService disappearing;

    @org.springframework.beans.factory.annotation.Autowired
    void setDisappearing(DisappearingService disappearing) { this.disappearing = disappearing; }

    /** TC-258: the chat's disappearing-message timer (peerId for a direct chat, groupId for a group). */
    @GetMapping("/disappearing")
    @Operation(summary = "Current disappearing-message timer of a chat")
    public ApiResponse<DisappearingView> disappearing(@AuthenticationPrincipal AuthenticatedUser me, @RequestParam(required = false) UUID peerId,
                                                      @RequestParam(required = false) UUID groupId) {
        return ApiResponse.ok(disappearing.get(me, peerId, groupId));
    }

    @PutMapping("/disappearing")
    @Operation(summary = "Turn disappearing messages on (24 h / 7 d / 30 d) or off; everyone in the chat gets the dated event")
    public ApiResponse<DisappearingView> setDisappearing(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody DisappearingRequest req) {
        return ApiResponse.ok(disappearing.set(me, req));
    }

    public MessagingController(MessagingService messaging) {
        this.messaging = messaging;
    }

    @PostMapping("/direct")
    @Operation(summary = "Send to one person (policy-enforced, idempotent on clientMessageId)")
    public ApiResponse<SendResult> sendDirect(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody SendDirectRequest req,
                                              @RequestHeader(value = "X-Device-Check", required = false) String deviceCheck) {
        return ApiResponse.ok(messaging.sendDirect(me, req, "1".equals(deviceCheck)));
    }

    @PostMapping("/group")
    @Operation(summary = "Send to a group (membership-enforced; blocks still apply)")
    public ApiResponse<SendResult> sendGroup(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody SendGroupRequest req,
                                             @RequestHeader(value = "X-Device-Check", required = false) String deviceCheck) {
        return ApiResponse.ok(messaging.sendGroup(me, req, "1".equals(deviceCheck)));
    }

    @GetMapping("/sync")
    @Operation(summary = "Pull pending envelopes for this device (oldest first)")
    public ApiResponse<SyncResponse> sync(@AuthenticationPrincipal AuthenticatedUser me, @RequestParam(defaultValue = "100") int limit) {
        return ApiResponse.ok(messaging.sync(me, limit));
    }

    @GetMapping("/resync")
    @Operation(summary = "This device's messages in one conversation after a sequence number (gap repair)")
    public ApiResponse<com.exiwave.messaging.dto.MessagingDtos.ResyncResponse> resync(@AuthenticationPrincipal AuthenticatedUser me,
            @RequestParam String conversation, @RequestParam(defaultValue = "0") long afterSeq, @RequestParam(defaultValue = "100") int limit) {
        return ApiResponse.ok(messaging.resync(me, conversation, afterSeq, limit));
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

    @PostMapping("/keys")
    @Operation(summary = "Key bundles of several users at once (e.g. a group's members); people you may not reach are listed in 'denied'")
    public ApiResponse<DeviceDtos.KeyBundlesMany> keysMany(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody DeviceDtos.KeyBundlesRequest req) {
        return ApiResponse.ok(messaging.keyBundlesMany(me, req.userIds()));
    }
}
