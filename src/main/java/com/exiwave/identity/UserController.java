package com.exiwave.identity;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.identity.dto.UserDtos.*;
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
import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/users")
@Tag(name = "Users")
public class UserController {
    private final UserService users;
    private final AccountLifecycleService lifecycle;
    private final AvatarService avatars;

    public UserController(UserService users, AccountLifecycleService lifecycle, AvatarService avatars) {
        this.users = users;
        this.lifecycle = lifecycle;
        this.avatars = avatars;
    }

    /** Upload/replace my profile photo. Raw image bytes; type comes from Content-Type. */
    @PutMapping(value = "/me/avatar", consumes = { MediaType.IMAGE_JPEG_VALUE, MediaType.IMAGE_PNG_VALUE, "image/webp" })
    public ApiResponse<Map<String, Instant>> setAvatar(@AuthenticationPrincipal AuthenticatedUser me, HttpServletRequest req) throws IOException {
        if (req.getContentLengthLong() > AvatarService.MAX_BYTES) throw new ApiException(ErrorCode.PAYLOAD_TOO_LARGE, "Profile photos must be under 1 MB.");
        try (InputStream in = req.getInputStream()) {
            byte[] data = in.readNBytes((int) AvatarService.MAX_BYTES + 1);
            if (data.length > AvatarService.MAX_BYTES) throw new ApiException(ErrorCode.PAYLOAD_TOO_LARGE, "Profile photos must be under 1 MB.");
            Instant at = avatars.setAvatar(me, req.getContentType(), data);
            return ApiResponse.ok(Map.of("avatarUpdatedAt", at));
        }
    }

    @DeleteMapping("/me/avatar")
    public ApiResponse<Void> deleteAvatar(@AuthenticationPrincipal AuthenticatedUser me) {
        avatars.deleteAvatar(me);
        return ApiResponse.ok();
    }

    @GetMapping("/{id}/avatar")
    public ResponseEntity<byte[]> getAvatar(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) {
        AvatarService.AvatarImage img = avatars.getAvatar(id, me == null ? null : me.userId());
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType(img.contentType()))
                .cacheControl(CacheControl.maxAge(Duration.ofHours(1)).cachePrivate())
                .body(img.data());
    }

    @GetMapping("/me")
    public ApiResponse<MeView> me(@AuthenticationPrincipal AuthenticatedUser me) {
        return ApiResponse.ok(users.me(me));
    }

    @PatchMapping("/me")
    public ApiResponse<MeView> update(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody UpdateProfile req) {
        return ApiResponse.ok(users.updateProfile(me, req));
    }

    @GetMapping("/me/export")
    public ApiResponse<Map<String, Object>> export(@AuthenticationPrincipal AuthenticatedUser me) {
        return ApiResponse.ok(lifecycle.export(me));
    }

    @PostMapping("/me/delete")
    public ApiResponse<Map<String, Instant>> requestDeletion(@AuthenticationPrincipal AuthenticatedUser me) {
        return ApiResponse.ok("Your account will be deleted after the grace period unless you sign in again.",
                Map.of("purgeAfter", lifecycle.requestDeletion(me)));
    }
}
