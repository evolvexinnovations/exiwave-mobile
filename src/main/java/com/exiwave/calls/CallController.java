package com.exiwave.calls;

import com.exiwave.calls.dto.CallDtos.*;
import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.api.PageResponse;
import com.exiwave.common.security.AuthenticatedUser;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import io.swagger.v3.oas.annotations.Operation;
import org.springframework.web.bind.annotation.*;

import java.util.UUID;

@RestController
@RequestMapping("/api/v1/calls")
@Tag(name = "Calls", description = "WebRTC call signalling (media is peer-to-peer / TURN)")
public class CallController {
    private final CallService calls;

    public CallController(CallService calls) {
        this.calls = calls;
    }

    @PostMapping
    public ApiResponse<CallView> initiate(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody InitiateRequest req) {
        return ApiResponse.ok(calls.initiate(me, req));
    }

    @GetMapping("/current")
    public ApiResponse<CallView> current(@AuthenticationPrincipal AuthenticatedUser me) {
        return ApiResponse.ok(calls.current(me).orElse(null));
    }

    @GetMapping("/history")
    public ApiResponse<PageResponse<CallView>> history(@AuthenticationPrincipal AuthenticatedUser me,
                                                       @RequestParam(defaultValue = "0") int page,
                                                       @RequestParam(defaultValue = "50") int size) {
        return ApiResponse.ok(calls.history(me, page, size));
    }

    @GetMapping("/ice-servers")
    public ApiResponse<IceConfig> ice(@AuthenticationPrincipal AuthenticatedUser me) {
        return ApiResponse.ok(calls.iceConfig(me));
    }

    @GetMapping("/livekit/selftest")
    @Operation(summary = "Call diagnostics: a short-lived token for a private self-test room (Settings → Calls → Run test)")
    public ApiResponse<LiveKitAccess> livekitSelfTest(@AuthenticationPrincipal AuthenticatedUser me) {
        return ApiResponse.ok(calls.livekitSelfTest(me));
    }

    @GetMapping("/{callId}/livekit")
    @Operation(summary = "LiveKit room access (url + scoped token) for a participant of this call")
    public ApiResponse<LiveKitAccess> livekit(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID callId) {
        return ApiResponse.ok(calls.livekitAccess(me, callId));
    }

    @GetMapping("/{callId}")
    public ApiResponse<CallView> get(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID callId) {
        return ApiResponse.ok(calls.get(me, callId));
    }

    @PostMapping("/{callId}/accept")
    public ApiResponse<CallView> accept(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID callId) {
        return ApiResponse.ok(calls.accept(me, callId));
    }

    @PostMapping("/{callId}/decline")
    public ApiResponse<CallView> decline(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID callId) {
        return ApiResponse.ok(calls.decline(me, callId));
    }

    @PostMapping("/{callId}/connected")
    public ApiResponse<CallView> connected(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID callId) {
        return ApiResponse.ok(calls.connected(me, callId));
    }

    @PostMapping("/{callId}/end")
    public ApiResponse<CallView> end(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID callId) {
        return ApiResponse.ok(calls.end(me, callId));
    }

    @PostMapping("/{callId}/signal")
    public ApiResponse<Void> signal(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID callId, @Valid @RequestBody Signal signal) {
        calls.signal(me, callId, signal);
        return ApiResponse.ok();
    }
}
