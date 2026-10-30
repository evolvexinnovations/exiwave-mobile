package com.exiwave.calls.link;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.security.AuthenticatedUser;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/call-links")
@Tag(name = "Call links")
public class CallLinkController {
    private final CallLinkService links;

    public CallLinkController(CallLinkService links) { this.links = links; }

    @PostMapping
    public ApiResponse<CallLinkService.LinkView> create(@AuthenticationPrincipal AuthenticatedUser me, @RequestBody(required = false) CallLinkService.CreateLink req) {
        return ApiResponse.ok(links.create(me, req));
    }

    @GetMapping("/mine")
    public ApiResponse<List<CallLinkService.LinkView>> mine(@AuthenticationPrincipal AuthenticatedUser me) {
        return ApiResponse.ok(links.mine(me));
    }

    @GetMapping("/{token}")
    public ApiResponse<CallLinkService.LinkView> preview(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable String token) {
        return ApiResponse.ok(links.preview(me, token));
    }

    @PostMapping("/{token}/join")
    public ApiResponse<CallLinkService.JoinResult> join(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable String token) {
        return ApiResponse.ok(links.join(me, token));
    }

    @PostMapping("/{token}/leave")
    public ApiResponse<Void> leave(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable String token) {
        links.leave(me, token);
        return ApiResponse.ok();
    }

    @DeleteMapping("/id/{id}")
    public ApiResponse<Void> revoke(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) {
        links.revoke(me, id);
        return ApiResponse.ok();
    }
}
