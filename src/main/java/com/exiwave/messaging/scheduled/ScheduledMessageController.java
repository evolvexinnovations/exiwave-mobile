package com.exiwave.messaging.scheduled;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.security.AuthenticatedUser;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/messages/scheduled")
@Tag(name = "Messaging")
public class ScheduledMessageController {
    private final ScheduledMessageService service;

    public ScheduledMessageController(ScheduledMessageService service) { this.service = service; }

    public record SentByPhone(@NotNull UUID envelopeId) {}

    @PostMapping
    @Operation(summary = "Schedule an already-encrypted message for later (idempotent on clientMessageId)")
    public ApiResponse<ScheduledMessageService.ScheduledView> schedule(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody ScheduledMessageService.ScheduleRequest req) {
        return ApiResponse.ok(service.schedule(me, req));
    }

    @GetMapping
    @Operation(summary = "My scheduled messages: waiting, needing my phone, failed, and sent in the last week")
    public ApiResponse<List<ScheduledMessageService.ScheduledView>> list(@AuthenticationPrincipal AuthenticatedUser me) {
        return ApiResponse.ok(service.list(me));
    }

    @DeleteMapping("/{id}")
    public ApiResponse<Void> cancel(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) {
        service.cancel(me, id); return ApiResponse.ok();
    }

    @PatchMapping("/{id}")
    @Operation(summary = "Move a waiting message to another time")
    public ApiResponse<ScheduledMessageService.ScheduledView> reschedule(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id,
                                                                        @Valid @RequestBody ScheduledMessageService.Reschedule req) {
        return ApiResponse.ok(service.reschedule(me, id, req));
    }

    @PostMapping("/{id}/sent")
    @Operation(summary = "The phone sent a 'needs your phone' message itself")
    public ApiResponse<ScheduledMessageService.ScheduledView> sentByPhone(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id, @Valid @RequestBody SentByPhone req) {
        return ApiResponse.ok(service.markSentByPhone(me, id, req.envelopeId()));
    }
}
