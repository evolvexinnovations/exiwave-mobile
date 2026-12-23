package com.exiwave.circles;

import com.exiwave.circles.CircleDtos.*;
import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.api.PageResponse;
import com.exiwave.common.security.AuthenticatedUser;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import java.io.IOException;
import java.io.InputStream;
import java.time.Duration;
import java.time.Instant;

import java.util.List;
import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/circles")
@Tag(name = "Circles", description = "Real-Life Circles: communities with shared updates, tasks and events")
public class CircleController {
    private final CircleService circles;
    private final CommunityGroupService communityGroups;

    public CircleController(CircleService circles, CommunityGroupService communityGroups) {
        this.circles = circles;
        this.communityGroups = communityGroups;
    }

    // ---- groups inside a community
    public record LinkGroup(@jakarta.validation.constraints.NotNull UUID groupId) {}
    public record NewGroup(@jakarta.validation.constraints.NotBlank @jakarta.validation.constraints.Size(max = 100) String name,
                           @jakarta.validation.constraints.Size(max = 500) String description) {}

    @GetMapping("/{circleId}/groups")
    public ApiResponse<List<CommunityGroupService.CommunityGroupView>> groups(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID circleId) {
        return ApiResponse.ok(communityGroups.list(me, circleId));
    }

    @PostMapping("/{circleId}/groups")
    public ApiResponse<CommunityGroupService.CommunityGroupView> linkGroup(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID circleId, @Valid @RequestBody LinkGroup req) {
        return ApiResponse.ok(communityGroups.link(me, circleId, req.groupId()));
    }

    @PostMapping("/{circleId}/groups/new")
    public ApiResponse<CommunityGroupService.CommunityGroupView> newGroup(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID circleId, @Valid @RequestBody NewGroup req) {
        return ApiResponse.ok(communityGroups.createGroup(me, circleId, req.name(), req.description()));
    }

    @DeleteMapping("/{circleId}/groups/{groupId}")
    public ApiResponse<Void> unlinkGroup(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID circleId, @PathVariable UUID groupId) {
        communityGroups.unlink(me, circleId, groupId);
        return ApiResponse.ok();
    }

    /** A community group's photo, for community members who aren't in that group yet. */
    @GetMapping("/{circleId}/groups/{groupId}/avatar")
    public ResponseEntity<byte[]> groupAvatar(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID circleId, @PathVariable UUID groupId) {
        var a = communityGroups.groupAvatar(me, circleId, groupId);
        return ResponseEntity.ok().contentType(MediaType.parseMediaType(a.getContentType()))
                .cacheControl(CacheControl.maxAge(Duration.ofHours(1)).cachePrivate()).body(a.getData());
    }

    // ---- profile image and cover banner (TC-247): community owner and admins set them; members and invitees see them
    @PutMapping(value = "/{circleId}/image/{kind}", consumes = { MediaType.IMAGE_JPEG_VALUE, MediaType.IMAGE_PNG_VALUE, "image/webp" })
    public ApiResponse<Map<String, Instant>> setImage(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID circleId, @PathVariable String kind,
                                                      HttpServletRequest req) throws IOException {
        if (req.getContentLengthLong() > CircleService.MAX_IMAGE_BYTES) throw new ApiException(ErrorCode.PAYLOAD_TOO_LARGE, "Images must be under 2 MB.");
        try (InputStream in = req.getInputStream()) {
            byte[] data = in.readNBytes((int) CircleService.MAX_IMAGE_BYTES + 1);
            return ApiResponse.ok(Map.of("updatedAt", circles.setImage(me, circleId, kind, req.getContentType(), data)));
        }
    }

    @GetMapping("/{circleId}/image/{kind}")
    public ResponseEntity<byte[]> image(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID circleId, @PathVariable String kind) {
        CircleService.Image img = circles.image(me, circleId, kind);
        return ResponseEntity.ok().contentType(MediaType.parseMediaType(img.contentType()))
                .cacheControl(CacheControl.maxAge(Duration.ofHours(1)).cachePrivate()).body(img.data());
    }

    @DeleteMapping("/{circleId}/image/{kind}")
    public ApiResponse<Void> deleteImage(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID circleId, @PathVariable String kind) {
        circles.deleteImage(me, circleId, kind);
        return ApiResponse.ok();
    }

    /** Members tab: search + pages (staff see everyone; members see the people who run it and themselves). */
    @GetMapping("/{circleId}/members/page")
    public ApiResponse<MemberPage> memberPage(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID circleId, @RequestParam(required = false) String q,
                                              @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "30") int size) {
        return ApiResponse.ok(circles.memberPage(me, circleId, q, page, size));
    }

    @PostMapping("/{circleId}/groups/{groupId}/join")
    public ApiResponse<CommunityGroupService.CommunityGroupView> joinGroup(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID circleId, @PathVariable UUID groupId) {
        return ApiResponse.ok(communityGroups.join(me, circleId, groupId));
    }

    @PostMapping
    public ApiResponse<CircleView> create(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody CreateCircle req) { return ApiResponse.ok(circles.create(me, req)); }

    @GetMapping
    public ApiResponse<PageResponse<CircleView>> mine(@AuthenticationPrincipal AuthenticatedUser me, @RequestParam(required = false) String state,
                                                      @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "50") int size) {
        return ApiResponse.ok(circles.mine(me, state, page, size));
    }

    /** 23 Dec: Circles ⋮ → My Invitations (pending, accepted, declined). */
    @GetMapping("/invitations")
    public ApiResponse<List<CircleService.MyInvitation>> invitations(@AuthenticationPrincipal AuthenticatedUser me) { return ApiResponse.ok(circles.invitations(me)); }

    @GetMapping("/search")
    public ApiResponse<PageResponse<CircleView>> search(@AuthenticationPrincipal AuthenticatedUser me, @RequestParam(required = false) String q,
                                                        @RequestParam(required = false) String sector, @RequestParam(defaultValue = "all") String verified,
                                                        @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "50") int size) {
        return ApiResponse.ok(circles.search(me, q, sector, verified, page, size));
    }

    @GetMapping("/{circleId}")
    public ApiResponse<CircleView> get(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID circleId) { return ApiResponse.ok(circles.get(me, circleId)); }

    @PatchMapping("/{circleId}")
    public ApiResponse<CircleView> update(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID circleId, @Valid @RequestBody UpdateCircle req) { return ApiResponse.ok(circles.update(me, circleId, req)); }

    @DeleteMapping("/{circleId}")
    public ApiResponse<Void> delete(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID circleId) { circles.delete(me, circleId); return ApiResponse.ok(); }

    /** The community's announcement group (created if missing). Community admins only. */
    @PostMapping("/{circleId}/announcements")
    public ApiResponse<Map<String, UUID>> announcements(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID circleId) { return ApiResponse.ok(circles.ensureAnnouncements(me, circleId)); }

    @GetMapping("/{circleId}/members")
    public ApiResponse<List<MemberView>> members(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID circleId) { return ApiResponse.ok(circles.listMembers(me, circleId)); }

    @PostMapping("/{circleId}/invites")
    public ApiResponse<Map<String, Integer>> invite(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID circleId, @Valid @RequestBody InviteMembers req) { return ApiResponse.ok(circles.invite(me, circleId, req)); }

    @PostMapping("/{circleId}/accept")
    public ApiResponse<CircleView> accept(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID circleId) { return ApiResponse.ok(circles.respond(me, circleId, true)); }

    @PostMapping("/{circleId}/decline")
    public ApiResponse<CircleView> decline(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID circleId) { return ApiResponse.ok(circles.respond(me, circleId, false)); }

    @PostMapping("/{circleId}/leave")
    public ApiResponse<Void> leave(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID circleId) { circles.leave(me, circleId); return ApiResponse.ok(); }

    @DeleteMapping("/{circleId}/members/{userId}")
    public ApiResponse<Void> remove(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID circleId, @PathVariable UUID userId) { circles.removeMember(me, circleId, userId); return ApiResponse.ok(); }

    @PutMapping("/{circleId}/members/{userId}/role")
    public ApiResponse<Void> role(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID circleId, @PathVariable UUID userId, @RequestParam CircleMember.Role role) { circles.setRole(me, circleId, userId, role); return ApiResponse.ok(); }

    @PostMapping("/{circleId}/items")
    public ApiResponse<ItemView> createItem(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID circleId, @Valid @RequestBody CreateItem req) { return ApiResponse.ok(circles.createItem(me, circleId, req)); }

    @GetMapping("/{circleId}/items")
    public ApiResponse<PageResponse<ItemView>> items(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID circleId, @RequestParam(required = false) String type,
                                                     @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "50") int size) {
        return ApiResponse.ok(circles.listItems(me, circleId, type, page, size));
    }

    @PatchMapping("/{circleId}/items/{itemId}")
    public ApiResponse<ItemView> updateItem(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID circleId, @PathVariable UUID itemId, @Valid @RequestBody UpdateItem req) { return ApiResponse.ok(circles.updateItem(me, circleId, itemId, req)); }

    @DeleteMapping("/{circleId}/items/{itemId}")
    public ApiResponse<Void> deleteItem(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID circleId, @PathVariable UUID itemId) { circles.deleteItem(me, circleId, itemId); return ApiResponse.ok(); }
}
