package com.exiwave.connect.web;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.connect.ops.PublicTriggerService;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.web.bind.annotation.*;

import java.util.UUID;

/**
 * Machine-to-machine triggers (no user session): API key or HMAC-signed webhook.
 * The raw body is read as a String so the webhook signature is computed over exactly the bytes sent.
 */
@RestController
@RequestMapping("/api/v1/public/connect")
@Tag(name = "ExiWave Connect — public triggers")
public class PublicConnectController {
    private final PublicTriggerService triggers;

    public PublicConnectController(PublicTriggerService triggers) {
        this.triggers = triggers;
    }

    @PostMapping("/workflows/{id}/runs")
    public ApiResponse<PublicTriggerService.Accepted> run(@RequestHeader(value = "X-ExiWave-Key", required = false) String key, @PathVariable UUID id,
                                                          @RequestHeader(value = "Idempotency-Key", required = false) String idem, @RequestBody(required = false) String body) {
        return ApiResponse.ok("Accepted", triggers.apiRun(key, id, body, idem));
    }

    @PostMapping("/hooks/{token}")
    public ApiResponse<PublicTriggerService.Accepted> hook(@PathVariable String token, @RequestHeader(value = "X-ExiWave-Signature", required = false) String sig,
                                                           @RequestHeader(value = "X-ExiWave-Timestamp", required = false) String ts,
                                                           @RequestHeader(value = "Idempotency-Key", required = false) String idem,
                                                           @RequestHeader(value = "X-ExiWave-Event-Id", required = false) String eventId, @RequestBody(required = false) String body) {
        return ApiResponse.ok("Accepted", triggers.webhook(token, sig, ts, idem != null ? idem : eventId, body));
    }
}
