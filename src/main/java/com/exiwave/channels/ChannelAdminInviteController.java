package com.exiwave.channels;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.security.AuthenticatedUser;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;
import java.util.UUID;

/** 30 Dec (owner): channel admin invites (accept to become an admin) and Transfer ownership. See ChannelAdminInviteService. */
@RestController
@RequestMapping("/api/v1/channels")
public class ChannelAdminInviteController {
    private final ChannelAdminInviteService invites;

    public ChannelAdminInviteController(ChannelAdminInviteService invites) { this.invites = invites; }

    @PostMapping("/{id}/admin-invites")
    public ApiResponse<ChannelAdminInviteService.InviteView> invite(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id,
                                                                    @RequestBody ChannelAdminInviteService.InviteRequest req) {
        return ApiResponse.ok(invites.invite(me, id, req.userId()));
    }

    @GetMapping("/{id}/admin-list")
    public ApiResponse<Map<String, Object>> adminList(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) {
        return ApiResponse.ok(invites.admins(me, id));
    }

    @DeleteMapping("/{id}/admin-invites/{inviteId}")
    public ApiResponse<Void> revoke(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id, @PathVariable UUID inviteId) {
        invites.revoke(me, id, inviteId); return ApiResponse.ok();
    }

    @PostMapping("/{id}/transfer-ownership")
    public ApiResponse<Void> transfer(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id,
                                      @RequestBody ChannelAdminInviteService.TransferRequest req) {
        invites.transferOwnership(me, id, req.userId()); return ApiResponse.ok();
    }

    @GetMapping("/admin-invites")
    public ApiResponse<List<ChannelAdminInviteService.InviteView>> mine(@AuthenticationPrincipal AuthenticatedUser me) {
        return ApiResponse.ok(invites.mine(me));
    }

    @GetMapping("/admin-invites/{inviteId}")
    public ApiResponse<ChannelAdminInviteService.InviteView> get(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID inviteId) {
        return ApiResponse.ok(invites.get(me, inviteId));
    }

    @PostMapping("/admin-invites/{inviteId}/accept")
    public ApiResponse<ChannelAdminInviteService.InviteView> accept(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID inviteId) {
        return ApiResponse.ok(invites.accept(me, inviteId));
    }

    @PostMapping("/admin-invites/{inviteId}/decline")
    public ApiResponse<Void> decline(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID inviteId) {
        invites.decline(me, inviteId); return ApiResponse.ok();
    }
}
