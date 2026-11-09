package com.exiwave.connect.messaging;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.security.AuthenticatedUser;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.UUID;

@RestController
@Tag(name = "ExiWave Connect — Business Messaging API")
public class BusinessMessagingController {
    private final BusinessMessaging messaging;

    public BusinessMessagingController(BusinessMessaging messaging) { this.messaging = messaging; }

    /** Server-to-server: authenticate with {@code X-ExiWave-Key}. Repeat-safe with {@code Idempotency-Key}. */
    @PostMapping("/api/v1/public/connect/messages")
    @Operation(summary = "Send a message (text, up to 3 buttons, and/or a product card) to an opted-in customer by phone number")
    public ApiResponse<BusinessMessaging.SendResult> send(@RequestHeader(value = "X-ExiWave-Key", required = false) String key,
                                                          @RequestHeader(value = "Idempotency-Key", required = false) String idem,
                                                          @Valid @RequestBody BusinessMessaging.SendRequest req) {
        return ApiResponse.ok(messaging.send(key, idem, req));
    }

    @GetMapping("/api/v1/connect/orgs/{orgId}/message-webhook")
    public ApiResponse<BusinessMessaging.WebhookView> webhook(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId) {
        return ApiResponse.ok(messaging.webhook(me, orgId));
    }

    @PutMapping("/api/v1/connect/orgs/{orgId}/message-webhook")
    @Operation(summary = "Where customer replies, button taps and opt-ins are sent (returns the signing secret once)")
    public ApiResponse<BusinessMessaging.WebhookView> saveWebhook(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId,
                                                                  @Valid @RequestBody BusinessMessaging.WebhookRequest req) {
        return ApiResponse.ok(messaging.saveWebhook(me, orgId, req));
    }

    @DeleteMapping("/api/v1/connect/orgs/{orgId}/message-webhook")
    public ApiResponse<Void> deleteWebhook(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId) {
        messaging.deleteWebhook(me, orgId);
        return ApiResponse.ok(null);
    }

    @PostMapping("/api/v1/connect/orgs/{orgId}/message-webhook/test")
    public ApiResponse<BusinessMessaging.WebhookView> testWebhook(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId) {
        return ApiResponse.ok(messaging.testWebhook(me, orgId));
    }
}
