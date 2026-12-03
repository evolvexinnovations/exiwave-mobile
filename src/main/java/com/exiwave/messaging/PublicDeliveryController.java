package com.exiwave.messaging;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.ratelimit.RateLimiter;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.web.bind.annotation.*;

import java.time.Duration;
import java.util.Map;
import java.util.UUID;

/**
 * TC-290: the recipient's phone confirms it received a message push — from the native push handler, so it works
 * while ExiWave is closed or frozen in the background. No login (the app may not be running); the per-delivery
 * token from the push is the proof and can only mark that one delivery as delivered.
 */
@RestController
@RequestMapping("/api/v1/public/deliveries")
@Tag(name = "Messages")
public class PublicDeliveryController {
    private final MessagingService messaging;
    private final RateLimiter rateLimiter;

    public PublicDeliveryController(MessagingService messaging, RateLimiter rateLimiter) {
        this.messaging = messaging;
        this.rateLimiter = rateLimiter;
    }

    public record ReceivedRequest(@NotBlank @Size(max = 128) String token) {}

    @PostMapping("/{deliveryId}/received")
    @Operation(summary = "Recipient device received the message push (token from the push): the sender sees delivered")
    public ApiResponse<Map<String, Boolean>> received(@PathVariable UUID deliveryId, @Valid @RequestBody ReceivedRequest req) {
        rateLimiter.check("dlv:ack:" + deliveryId, 10, Duration.ofMinutes(10));
        return ApiResponse.ok(Map.of("delivered", messaging.receivedFromPush(deliveryId, req.token())));
    }
}
