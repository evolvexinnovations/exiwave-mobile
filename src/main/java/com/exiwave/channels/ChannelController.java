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
                                                                            @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "20") int size) {
        return ApiResponse.ok(channels.directory(me, q, page, size));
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
    public ApiResponse<ChannelService.ChannelView> follow(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) { return ApiResponse.ok(channels.follow(me, id)); }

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
