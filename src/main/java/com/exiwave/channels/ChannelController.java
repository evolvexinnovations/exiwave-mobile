package com.exiwave.channels;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.api.PageResponse;
import com.exiwave.common.security.AuthenticatedUser;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.io.IOException;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/channels")
@Tag(name = "Channels")
public class ChannelController {
    private final ChannelService channels;

    public ChannelController(ChannelService channels, ChannelAdminService adminService) { this.channels = channels; this.adminService = adminService; }

    @PostMapping
    public ApiResponse<ChannelService.ChannelView> create(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody ChannelService.CreateChannel req) {
        return ApiResponse.ok(channels.create(me, req));
    }

    @GetMapping("/directory")
    public ApiResponse<PageResponse<ChannelService.ChannelView>> directory(@AuthenticationPrincipal AuthenticatedUser me, @RequestParam(defaultValue = "") String q,
                                                                            @RequestParam(required = false) String categories,
                                                                            @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "20") int size) {
        return ApiResponse.ok(channels.directory(me, q, categories, page, size));
    }

    // ---- 23 Dec (Channels settings): privacy, invite code, photo, blocked channels

    // ---- 23 Dec (V108): banner, media / links, channel Status

    @PutMapping(value = "/{id}/banner", consumes = { MediaType.IMAGE_JPEG_VALUE, MediaType.IMAGE_PNG_VALUE, "image/webp" })
    public ApiResponse<java.util.Map<String, Instant>> setBanner(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id, HttpServletRequest req) throws IOException {
        if (req.getContentLengthLong() > ChannelService.MAX_BANNER) throw com.exiwave.common.error.ApiException.badRequest("Channel banners must be under 2 MB.");
        try (var in = req.getInputStream()) {
            byte[] data = in.readNBytes((int) ChannelService.MAX_BANNER + 1);
            return ApiResponse.ok(java.util.Map.of("bannerUpdatedAt", channels.setBanner(me, id, req.getContentType(), data)));
        }
    }

    @GetMapping("/{id}/banner")
    public ResponseEntity<byte[]> banner(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) {
        ChannelService.Avatar a = channels.banner(me, id);
        return ResponseEntity.ok().contentType(MediaType.parseMediaType(a.contentType())).cacheControl(CacheControl.maxAge(Duration.ofDays(1)).cachePrivate()).body(a.data());
    }

    @GetMapping("/{id}/shared")
    public ApiResponse<ChannelService.Shared> shared(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) { return ApiResponse.ok(channels.shared(me, id)); }

    @org.springframework.beans.factory.annotation.Autowired private ChannelStatusService statuses;

    @GetMapping("/status-feed")
    public ApiResponse<List<ChannelStatusService.FeedChannel>> statusFeed(@AuthenticationPrincipal AuthenticatedUser me) { return ApiResponse.ok(statuses.feed(me)); }

    @GetMapping("/{id}/status")
    public ApiResponse<List<ChannelStatusService.ChannelStatusView>> statusList(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) { return ApiResponse.ok(statuses.list(me, id)); }

    @PostMapping("/{id}/status")
    public ApiResponse<ChannelStatusService.ChannelStatusView> postStatus(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id, @Valid @RequestBody ChannelStatusService.CreateChannelStatus req) {
        return ApiResponse.ok(statuses.post(me, id, req));
    }

    @PostMapping("/{id}/status/{statusId}/view")
    public ApiResponse<Void> viewStatus(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id, @PathVariable UUID statusId) { statuses.view(me, id, statusId); return ApiResponse.ok(); }

    @GetMapping("/{id}/status/{statusId}/viewers")
    public ApiResponse<ChannelStatusService.Viewers> statusViewers(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id, @PathVariable UUID statusId) {
        return ApiResponse.ok(statuses.viewers(me, id, statusId));
    }

    @DeleteMapping("/{id}/status/{statusId}")
    public ApiResponse<Void> deleteStatus(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id, @PathVariable UUID statusId) { statuses.delete(me, id, statusId); return ApiResponse.ok(); }

    @GetMapping("/{id}/info")
    public ApiResponse<ChannelService.ChannelInfo> info(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) { return ApiResponse.ok(channels.info(me, id)); }

    @GetMapping("/blocked")
    public ApiResponse<List<ChannelService.BlockedChannel>> blocked(@AuthenticationPrincipal AuthenticatedUser me) { return ApiResponse.ok(channels.blockedChannels(me)); }

    @PostMapping("/{id}/block")
    public ApiResponse<Void> block(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) { channels.block(me, id); return ApiResponse.ok(); }

    @DeleteMapping("/{id}/block")
    public ApiResponse<Void> unblock(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) { channels.unblock(me, id); return ApiResponse.ok(); }

    @PatchMapping("/{id}/privacy")
    public ApiResponse<ChannelService.ChannelView> privacy(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id, @Valid @RequestBody ChannelService.UpdatePrivacy req) {
        return ApiResponse.ok(channels.updatePrivacy(me, id, req));
    }

    @PostMapping("/{id}/invite-code")
    public ApiResponse<ChannelService.ChannelView> inviteCode(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) {
        return ApiResponse.ok(channels.newInviteCode(me, id));
    }

    @PutMapping(value = "/{id}/avatar", consumes = { MediaType.IMAGE_JPEG_VALUE, MediaType.IMAGE_PNG_VALUE, "image/webp" })
    public ApiResponse<java.util.Map<String, Instant>> setAvatar(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id, HttpServletRequest req) throws IOException {
        if (req.getContentLengthLong() > ChannelService.MAX_AVATAR) throw com.exiwave.common.error.ApiException.badRequest("Channel photos must be under 1 MB.");
        try (var in = req.getInputStream()) {
            byte[] data = in.readNBytes((int) ChannelService.MAX_AVATAR + 1);
            return ApiResponse.ok(java.util.Map.of("avatarUpdatedAt", channels.setAvatar(me, id, req.getContentType(), data)));
        }
    }

    @DeleteMapping("/{id}/avatar")
    public ApiResponse<Void> deleteAvatar(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) { channels.deleteAvatar(me, id); return ApiResponse.ok(); }

    @GetMapping("/{id}/avatar")
    public ResponseEntity<byte[]> avatar(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id,
                                         @RequestParam(value = "optional", defaultValue = "false") boolean optional) {
        // 27 Dec: ?optional=1 (the web) gets 204 No Content when there is no photo (or it's hidden by privacy), instead
        // of a 404 that browsers print as a red console error. Without it the answer is unchanged (the phone).
        ChannelService.Avatar a;
        try { a = channels.avatar(me, id); }
        catch (com.exiwave.common.error.ApiException e) {
            if (optional && com.exiwave.common.error.ApiException.isNotFound(e)) return ResponseEntity.noContent().cacheControl(CacheControl.noCache().cachePrivate()).build();
            throw e;
        }
        return ResponseEntity.ok().contentType(MediaType.parseMediaType(a.contentType())).cacheControl(CacheControl.maxAge(Duration.ofDays(1)).cachePrivate()).body(a.data());
    }

    @GetMapping("/mine")
    public ApiResponse<List<ChannelService.ChannelView>> mine(@AuthenticationPrincipal AuthenticatedUser me) { return ApiResponse.ok(channels.mine(me)); }

    @GetMapping("/{id}")
    public ApiResponse<ChannelService.ChannelView> get(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) { return ApiResponse.ok(channels.get(me, id)); }

    @PatchMapping("/{id}")
    public ApiResponse<ChannelService.ChannelView> update(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id, @Valid @RequestBody ChannelService.UpdateChannel req) {
        return ApiResponse.ok(channels.update(me, id, req));
    }

    /** Owner/admin: reopen a deleted channel; it is public again. */
    @PostMapping("/{id}/reopen")
    public ApiResponse<ChannelService.ChannelView> reopen(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) { return ApiResponse.ok(channels.reopen(me, id)); }

    @DeleteMapping("/{id}")
    public ApiResponse<Void> delete(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) { channels.delete(me, id); return ApiResponse.ok(); }

    @PostMapping("/{id}/follow")
    public ApiResponse<ChannelService.ChannelView> follow(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id,
                                                          @RequestParam(required = false) String code) { return ApiResponse.ok(channels.follow(me, id, code)); }

    @DeleteMapping("/{id}/follow")
    public ApiResponse<Void> unfollow(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) { channels.unfollow(me, id); return ApiResponse.ok(); }

    @PatchMapping("/{id}/follow")
    public ApiResponse<ChannelService.ChannelView> mute(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id, @RequestBody ChannelService.SetMuted req) {
        return ApiResponse.ok(channels.setMuted(me, id, req.muted()));
    }

    @PostMapping("/{id}/admins")
    public ApiResponse<Void> addAdmin(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id, @RequestBody ChannelService.AddAdmin req) {
        channels.addAdmin(me, id, req.userId()); return ApiResponse.ok();
    }

    @DeleteMapping("/{id}/admins/{userId}")
    public ApiResponse<Void> removeAdmin(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id, @PathVariable UUID userId) {
        channels.removeAdmin(me, id, userId); return ApiResponse.ok();
    }

    // 30 Dec (tester row 33): ask to follow a private channel; admins approve or decline.
    // 30 Dec (tester row 56): invite people to follow; they Accept or Decline.
    @PostMapping("/{id}/invites")
    public ApiResponse<Map<String, Integer>> invite(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id, @Valid @RequestBody ChannelService.InviteMembers req) {
        return ApiResponse.ok(Map.of("invited", channels.inviteMembers(me, id, req.userIds())));
    }
    @PostMapping("/{id}/invites/accept")
    public ApiResponse<ChannelService.ChannelView> acceptInvite(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) { return ApiResponse.ok(channels.acceptInvite(me, id)); }
    @PostMapping("/{id}/invites/decline")
    public ApiResponse<ChannelService.ChannelView> declineInvite(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) { return ApiResponse.ok(channels.declineInvite(me, id)); }
    // 30 Dec (tester row 52): vote in a poll / quiz, answer a question; admins read the answers.
    @PostMapping("/{id}/posts/{postId}/vote")
    public ApiResponse<ChannelService.PostView> vote(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id, @PathVariable UUID postId, @Valid @RequestBody ChannelService.Vote req) {
        return ApiResponse.ok(channels.vote(me, id, postId, req));
    }
    @GetMapping("/{id}/posts/{postId}/answers")
    public ApiResponse<List<ChannelService.PollAnswer>> answers(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id, @PathVariable UUID postId) {
        return ApiResponse.ok(channels.answers(me, id, postId));
    }

    @PostMapping("/{id}/join-request")
    public ApiResponse<ChannelService.ChannelView> requestToJoin(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) {
        return ApiResponse.ok(channels.requestToJoin(me, id));
    }

    @DeleteMapping("/{id}/join-request")
    public ApiResponse<ChannelService.ChannelView> cancelJoinRequest(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) {
        return ApiResponse.ok(channels.cancelJoinRequest(me, id));
    }

    @GetMapping("/{id}/join-requests")
    public ApiResponse<List<ChannelService.JoinRequestView>> joinRequests(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) {
        return ApiResponse.ok(channels.joinRequests(me, id));
    }

    @PostMapping("/{id}/join-requests/{userId}/approve")
    public ApiResponse<Void> approveJoin(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id, @PathVariable UUID userId) {
        channels.approveJoin(me, id, userId); return ApiResponse.ok();
    }

    @PostMapping("/{id}/join-requests/{userId}/decline")
    public ApiResponse<Void> declineJoin(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id, @PathVariable UUID userId) {
        channels.declineJoin(me, id, userId); return ApiResponse.ok();
    }

    // 30 Dec (tester row 36): a file or voice message on an update (the raw bytes; name and length as parameters).
    @PutMapping("/{id}/posts/{postId}/file")
    public ApiResponse<ChannelService.PostView> setFile(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id, @PathVariable UUID postId,
                                                        @RequestParam(required = false) String name, @RequestParam(required = false) Integer durationMs,
                                                        HttpServletRequest http) throws IOException {
        byte[] data = http.getInputStream().readNBytes((int) ChannelService.MAX_FILE + 1);
        return ApiResponse.ok(channels.setFile(me, id, postId, http.getContentType(), name, durationMs, data));
    }

    @GetMapping("/{id}/posts/{postId}/file")
    public ResponseEntity<byte[]> file(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id, @PathVariable UUID postId) {
        ChannelService.FileData f = channels.file(me, id, postId);
        return ResponseEntity.ok().contentType(MediaType.parseMediaType(f.contentType()))
                .header(org.springframework.http.HttpHeaders.CONTENT_DISPOSITION, org.springframework.http.ContentDisposition.attachment()
                        .filename(f.fileName(), java.nio.charset.StandardCharsets.UTF_8).build().toString())
                .header("X-Content-Type-Options", "nosniff")
                .cacheControl(CacheControl.maxAge(Duration.ofDays(7)).cachePrivate()).body(f.data());
    }

    @GetMapping("/{id}/posts")
    public ApiResponse<List<ChannelService.PostView>> posts(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id,
                                                            @RequestParam(required = false) Instant before, @RequestParam(defaultValue = "30") int limit) {
        return ApiResponse.ok(channels.posts(me, id, before, limit));
    }

    @PostMapping("/{id}/posts")
    public ApiResponse<ChannelService.PostView> post(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id, @Valid @RequestBody ChannelService.CreatePost req) {
        return ApiResponse.ok(channels.post(me, id, req));
    }

    @PatchMapping("/{id}/posts/{postId}")
    public ApiResponse<ChannelService.PostView> edit(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id, @PathVariable UUID postId, @Valid @RequestBody ChannelService.CreatePost req) {
        return ApiResponse.ok(channels.edit(me, id, postId, req));
    }

    @DeleteMapping("/{id}/posts/{postId}")
    public ApiResponse<Void> deletePost(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id, @PathVariable UUID postId) {
        channels.deletePost(me, id, postId); return ApiResponse.ok();
    }

    @PutMapping(value = "/{id}/posts/{postId}/image", consumes = { MediaType.IMAGE_JPEG_VALUE, MediaType.IMAGE_PNG_VALUE, "image/webp" })
    public ApiResponse<Void> setImage(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id, @PathVariable UUID postId, HttpServletRequest http) throws IOException {
        byte[] data = http.getInputStream().readNBytes((int) ChannelService.MAX_IMAGE + 1);
        channels.setImage(me, id, postId, http.getContentType(), data);
        return ApiResponse.ok();
    }

    @GetMapping("/{id}/posts/{postId}/image")
    public ResponseEntity<byte[]> image(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id, @PathVariable UUID postId) {
        ChannelService.Image img = channels.image(me, id, postId);
        return ResponseEntity.ok().contentType(MediaType.parseMediaType(img.contentType()))
                .cacheControl(CacheControl.maxAge(Duration.ofDays(7)).cachePrivate()).body(img.data());
    }

    @PutMapping("/{id}/posts/{postId}/reaction")
    public ApiResponse<ChannelService.PostView> react(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id, @PathVariable UUID postId, @Valid @RequestBody ChannelService.React req) {
        return ApiResponse.ok(channels.react(me, id, postId, req.emoji()));
    }

    @DeleteMapping("/{id}/posts/{postId}/reaction")
    public ApiResponse<ChannelService.PostView> unreact(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id, @PathVariable UUID postId) {
        return ApiResponse.ok(channels.react(me, id, postId, null));
    }

    // ---------------------------------------------------------------- 3 Dec: followers + verification

    private final ChannelAdminService adminService;

    @GetMapping("/{id}/followers")
    public ApiResponse<com.exiwave.common.api.PageResponse<ChannelAdminService.FollowerView>> followers(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id,
            @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "50") int size) {
        return ApiResponse.ok(adminService.followers(me, id, page, size));
    }

    @GetMapping("/{id}/verification")
    public ApiResponse<ChannelAdminService.VerificationView> verification(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) {
        return ApiResponse.ok(adminService.verification(me, id));
    }

    @PostMapping("/{id}/verification")
    public ApiResponse<ChannelAdminService.VerificationView> applyVerification(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id,
            @jakarta.validation.Valid @RequestBody ChannelAdminService.VerificationApply req) {
        return ApiResponse.ok(adminService.apply(me, id, req));
    }

    @DeleteMapping("/{id}/verification")
    public ApiResponse<Void> cancelVerification(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) {
        adminService.cancel(me, id); return ApiResponse.ok();
    }

    // ---------------------------------------------------------------- 23 Dec: paid verification plans (mockup 5–6)

    @org.springframework.beans.factory.annotation.Autowired private ChannelPlanService plans;

    @GetMapping("/{id}/verification/plan")
    public ApiResponse<ChannelPlanService.Overview> verificationPlan(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) {
        return ApiResponse.ok(plans.overview(me, id));
    }

    public record PlanOrderRequest(@jakarta.validation.constraints.NotBlank String plan) {}

    @PostMapping("/{id}/verification/plan/order")
    public ApiResponse<ChannelPlanService.OrderView> verificationOrder(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id,
            @jakarta.validation.Valid @RequestBody PlanOrderRequest req) {
        return ApiResponse.ok(plans.order(me, id, req.plan()));
    }

    public record PlanConfirmRequest(@jakarta.validation.constraints.NotBlank String orderId, @jakarta.validation.constraints.NotBlank String paymentId,
                                     @jakarta.validation.constraints.NotBlank String signature) {}

    @PostMapping("/{id}/verification/plan/confirm")
    public ApiResponse<ChannelPlanService.Overview> verificationConfirm(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id,
            @jakarta.validation.Valid @RequestBody PlanConfirmRequest req) {
        return ApiResponse.ok(plans.confirm(me, id, new ChannelPlanService.Confirm(req.orderId(), req.paymentId(), req.signature())));
    }

    @GetMapping("/verification/queue")
    public ApiResponse<com.exiwave.common.api.PageResponse<ChannelAdminService.RequestView>> verificationQueue(@AuthenticationPrincipal AuthenticatedUser me,
            @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "20") int size) {
        return ApiResponse.ok(adminService.queue(me, page, size));
    }

    @PostMapping("/verification/{requestId}/decision")
    public ApiResponse<ChannelAdminService.RequestView> decide(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID requestId,
            @jakarta.validation.Valid @RequestBody ChannelAdminService.Decision req) {
        return ApiResponse.ok(adminService.decide(me, requestId, req));
    }

    @DeleteMapping("/{id}/verified")
    public ApiResponse<Void> revokeVerification(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id, @RequestParam(required = false) String reason) {
        adminService.revoke(me, id, reason); return ApiResponse.ok();
    }
}
