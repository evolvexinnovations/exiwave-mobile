package com.exiwave.groups;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.api.PageResponse;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.groups.dto.GroupDtos.*;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/groups")
@Tag(name = "Groups")
public class GroupController {
    private final GroupService groups;

    public GroupController(GroupService groups) {
        this.groups = groups;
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
                                                         @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "50") int size) {
        return ApiResponse.ok(groups.myInvites(me, page, size));
    }

    @PostMapping("/invites/{inviteId}/accept")
    public ApiResponse<GroupView> accept(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID inviteId) {
        return ApiResponse.ok(groups.acceptInvite(me, inviteId));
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
}
