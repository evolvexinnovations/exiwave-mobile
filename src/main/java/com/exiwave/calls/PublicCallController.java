package com.exiwave.calls;

import com.exiwave.common.api.ApiResponse;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.web.bind.annotation.*;

import java.util.Map;
import java.util.UUID;

/**
 * Called by the callee's phone straight from the incoming-call push when ExiWave is closed and the
 * person is on a normal phone call. No login (the app isn't running); the signed token from the push
 * is the proof, and it can only end that one ringing call as BUSY.
 */
@RestController
@RequestMapping("/api/v1/public/calls")
@Tag(name = "Calls")
public class PublicCallController {
    private final CallService calls;
    public PublicCallController(CallService calls) { this.calls = calls; }

    public record BusyRequest(@NotBlank @Size(max = 128) String token) {}

    @PostMapping("/{callId}/ringing")
    @Operation(summary = "Callee's phone is ringing (from the push, app closed): the caller sees Ringing (token from the push)")
    public ApiResponse<Map<String, Boolean>> ringing(@PathVariable UUID callId, @Valid @RequestBody BusyRequest req) {
        return ApiResponse.ok(Map.of("alerted", calls.ringingFromPush(callId, req.token())));
    }

    @PostMapping("/{callId}/busy")
    @Operation(summary = "Callee is on a normal phone call: end this ringing call as BUSY (token from the push)")
    public ApiResponse<Map<String, Boolean>> busy(@PathVariable UUID callId, @Valid @RequestBody BusyRequest req) {
        return ApiResponse.ok(Map.of("ended", calls.busyFromPush(callId, req.token())));
    }
}
