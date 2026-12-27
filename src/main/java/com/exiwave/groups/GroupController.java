package com.exiwave.groups;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.api.PageResponse;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import com.exiwave.groups.dto.GroupDtos.*;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.io.IOException;
import java.io.InputStream;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/groups")
@Tag(name = "Groups")
public class GroupController {
    private final GroupService groups;
    private final GroupAvatarService groupAvatars;

    public GroupController(GroupService groups, GroupAvatarService groupAvatars) {
        this.groups = groups;
        this.groupAvatars = groupAvatars;
    }

    @PostMapping
    public ApiResponse<GroupView> create(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody CreateGroup req) {
        return ApiResponse.ok(groups.create(me, req));
    }

    @GetMapping
    public ApiResponse<PageResponse<GroupView>> mine(@AuthenticationPrincipal AuthenticatedUser me,
                                                     @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "50") int size) {
        return ApiResponse.ok(groups.mine(me, page, size));
    }

    @GetMapping("/invites")
    public ApiResponse<PageResponse<InviteView>> invites(@AuthenticationPrincipal AuthenticatedUser me,
                                                         @RequestParam(defaultValue = "false") boolean past,
                                                         @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "50") int size) {
        return ApiResponse.ok(groups.myInvites(me, past, page, size));
    }

    @PostMapping("/invites/{inviteId}/accept")
    public ApiResponse<GroupView> accept(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID inviteId) {
        return ApiResponse.ok(groups.acceptInvite(me, inviteId));
    }

    @GetMapping("/join/{token}")
    public ApiResponse<GroupPreview> preview(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable String token) {
        return ApiResponse.ok(groups.preview(me, token));
    }

    @PostMapping("/join/{token}")
    public ApiResponse<JoinResult> join(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable String token) {
        return ApiResponse.ok(groups.join(me, token));
    }

    @DeleteMapping("/join/{token}/request")
    public ApiResponse<Void> cancelJoin(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable String token) {
        groups.cancelJoinRequest(me, token);
        return ApiResponse.ok();
    }

    @GetMapping("/{groupId}/invite-link")
    public ApiResponse<InviteLinkView> inviteLink(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID groupId) {
        return ApiResponse.ok(groups.inviteLink(me, groupId));
    }

    @PostMapping("/{groupId}/invite-link/reset")
    public ApiResponse<InviteLinkView> resetInviteLink(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID groupId) {
        return ApiResponse.ok(groups.resetInviteLink(me, groupId));
    }

    @GetMapping("/{groupId}/join-requests")
    public ApiResponse<List<JoinRequestView>> joinRequests(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID groupId) {
        return ApiResponse.ok(groups.joinRequests(me, groupId));
    }

    @PostMapping("/{groupId}/join-requests/{userId}/approve")
    public ApiResponse<Void> approve(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID groupId, @PathVariable UUID userId) {
        groups.decideJoinRequest(me, groupId, userId, true);
        return ApiResponse.ok();
    }

    @PostMapping("/{groupId}/join-requests/{userId}/reject")
    public ApiResponse<Void> reject(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID groupId, @PathVariable UUID userId) {
        groups.decideJoinRequest(me, groupId, userId, false);
        return ApiResponse.ok();
    }

    @PostMapping("/invites/{inviteId}/decline")
    public ApiResponse<Void> decline(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID inviteId) {
        groups.declineInvite(me, inviteId);
        return ApiResponse.ok();
    }

    @GetMapping("/{groupId}")
    public ApiResponse<GroupView> get(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID groupId) {
        return ApiResponse.ok(groups.get(me, groupId));
    }

    @PatchMapping("/{groupId}")
    public ApiResponse<GroupView> update(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID groupId, @Valid @RequestBody UpdateGroup req) {
        return ApiResponse.ok(groups.update(me, groupId, req));
    }

    @DeleteMapping("/{groupId}")
    public ApiResponse<Void> delete(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID groupId) {
        groups.delete(me, groupId);
        return ApiResponse.ok();
    }

    @GetMapping("/{groupId}/settings")
    public ApiResponse<GroupSettingsView> settings(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID groupId) {
        return ApiResponse.ok(groups.settings(me, groupId));
    }

    @PatchMapping("/{groupId}/settings")
    public ApiResponse<GroupSettingsView> updateSettings(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID groupId,
                                                         @Valid @RequestBody UpdateGroupSettings req) {
        return ApiResponse.ok(groups.updateSettings(me, groupId, req));
    }

    @GetMapping("/{groupId}/members")
    public ApiResponse<List<MemberView>> members(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID groupId) {
        return ApiResponse.ok(groups.listMembers(me, groupId));
    }

    @PostMapping("/{groupId}/invites")
    public ApiResponse<Map<String, Integer>> invite(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID groupId, @Valid @RequestBody InviteRequest req) {
        return ApiResponse.ok(groups.invite(me, groupId, req));
    }

    @PostMapping("/{groupId}/leave")
    public ApiResponse<Void> leave(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID groupId) {
        groups.leave(me, groupId);
        return ApiResponse.ok();
    }

    @DeleteMapping("/{groupId}/members/{userId}")
    public ApiResponse<Void> remove(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID groupId, @PathVariable UUID userId) {
        groups.removeMember(me, groupId, userId);
        return ApiResponse.ok();
    }

    @PutMapping("/{groupId}/members/{userId}/role")
    public ApiResponse<Void> role(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID groupId, @PathVariable UUID userId, @Valid @RequestBody SetRole req) {
        groups.setRole(me, groupId, userId, req);
        return ApiResponse.ok();
    }

    /** Upload/replace the group photo. Raw image bytes; type comes from Content-Type. Any member may set it. */
    @PutMapping(value = "/{groupId}/avatar", consumes = { MediaType.IMAGE_JPEG_VALUE, MediaType.IMAGE_PNG_VALUE, "image/webp" })
    public ApiResponse<Map<String, Instant>> setAvatar(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID groupId, HttpServletRequest req) throws IOException {
        if (req.getContentLengthLong() > GroupAvatarService.MAX_BYTES) throw new ApiException(ErrorCode.PAYLOAD_TOO_LARGE, "Group photos must be under 1 MB.");
        try (InputStream in = req.getInputStream()) {
            byte[] data = in.readNBytes((int) GroupAvatarService.MAX_BYTES + 1);
            if (data.length > GroupAvatarService.MAX_BYTES) throw new ApiException(ErrorCode.PAYLOAD_TOO_LARGE, "Group photos must be under 1 MB.");
            Instant at = groupAvatars.setAvatar(me, groupId, req.getContentType(), data);
            return ApiResponse.ok(Map.of("avatarUpdatedAt", at));
        }
    }

    @DeleteMapping("/{groupId}/avatar")
    public ApiResponse<Void> deleteAvatar(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID groupId) {
        groupAvatars.deleteAvatar(me, groupId);
        return ApiResponse.ok();
    }

    @GetMapping("/{groupId}/avatar")
    public ResponseEntity<byte[]> getAvatar(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID groupId,
                                            @RequestParam(value = "optional", defaultValue = "false") boolean optional) {
        // 27 Dec: ?optional=1 (the web) gets 204 No Content when there is no photo (or it's hidden by privacy), instead
        // of a 404 that browsers print as a red console error. Without it the answer is unchanged (the phone).
        GroupAvatarService.AvatarImage img;
        try { img = groupAvatars.getAvatar(me, groupId); }
        catch (com.exiwave.common.error.ApiException e) {
            if (optional && com.exiwave.common.error.ApiException.isNotFound(e)) return ResponseEntity.noContent().cacheControl(CacheControl.noCache().cachePrivate()).build();
            throw e;
        }
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType(img.contentType()))
                .cacheControl(CacheControl.maxAge(Duration.ofHours(1)).cachePrivate())
                .body(img.data());
    }
}
