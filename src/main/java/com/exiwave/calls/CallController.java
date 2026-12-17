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
    private final com.exiwave.assistant.AssistantService assistant;

    private final CallLogService callLog;

    public CallController(CallService calls, com.exiwave.assistant.AssistantService assistant, CallLogService callLog) {
        this.calls = calls;
        this.assistant = assistant;
        this.callLog = callLog;
    }

    public record DeleteCallsRequest(java.util.List<UUID> ids) {}

    @PostMapping("/history/delete")
    @Operation(summary = "Delete calls from my call log (1:1 and group calls; only my log changes)")
    public ApiResponse<java.util.Map<String, Integer>> deleteFromLog(@AuthenticationPrincipal AuthenticatedUser me, @RequestBody DeleteCallsRequest req) {
        return ApiResponse.ok(java.util.Map.of("deleted", callLog.hide(me, req == null ? null : req.ids())));
    }

    /** 17 Dec (TC45): with a peerId or groupId, only the calls of that chat ("Clear chat"); without, the whole log. */
    public record ClearCallsRequest(UUID peerId, UUID groupId) {}

    @PostMapping("/history/clear")
    @Operation(summary = "Clear my whole call log, or only the calls with one person / in one group")
    public ApiResponse<java.util.Map<String, Integer>> clearLog(@AuthenticationPrincipal AuthenticatedUser me, @RequestBody(required = false) ClearCallsRequest req) {
        int n = req != null && (req.peerId() != null || req.groupId() != null) ? callLog.clearWith(me, req.peerId(), req.groupId()) : callLog.clear(me);
        return ApiResponse.ok(java.util.Map.of("deleted", n));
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
    @Operation(summary = "Decline a ringing call; body {reason: BUSY} when this phone is on a normal phone call")
    public ApiResponse<CallView> decline(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID callId,
                                         @Valid @RequestBody(required = false) DeclineRequest req) {
        return ApiResponse.ok(calls.decline(me, callId, req != null && "BUSY".equals(req.reason())));
    }

    @PostMapping("/{callId}/ringing")
    @Operation(summary = "Callee device reports it is ringing (drives the caller's ringback)")
    public ApiResponse<CallView> ringing(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID callId) {
        return ApiResponse.ok(calls.ringing(me, callId));
    }

    @PutMapping("/{callId}/captions/consent")
    @Operation(summary = "Allow or stop captioning/translation of MY speech in this call")
    public ApiResponse<CallView> captionsConsent(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID callId, @Valid @RequestBody CaptionsConsent req) {
        return ApiResponse.ok(calls.setCaptionsConsent(me, callId, req.share()));
    }

    @PostMapping("/{callId}/captions/translate")
    @Operation(summary = "Translate one finalized caption of the other participant (requires their consent)")
    public ApiResponse<CaptionTranslateResult> translateCaption(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID callId,
                                                                @Valid @RequestBody CaptionTranslateRequest req) {
        return ApiResponse.ok(calls.translateCaption(me, callId, req, r -> assistant.translateText(r.text(), r.to(), r.from())));
    }

    @PostMapping("/{callId}/quality")
    @Operation(summary = "Aggregate media statistics for this call leg (metrics only; no content)")
    public ApiResponse<Void> quality(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID callId, @Valid @RequestBody QualityReport req) {
        calls.reportQuality(me, callId, req);
        return ApiResponse.ok();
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
