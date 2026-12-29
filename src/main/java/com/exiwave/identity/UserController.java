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
    private final UsernameService usernames;
    private final AuthService auth;
    private final com.exiwave.contacts.ProfileUpdateFanout profileFanout;

    public UserController(UserService users, AccountLifecycleService lifecycle, AvatarService avatars, UsernameService usernames, AuthService auth,
                          com.exiwave.contacts.ProfileUpdateFanout profileFanout) {
        this.profileFanout = profileFanout;
        this.usernames = usernames;
        this.auth = auth;
        this.users = users;
        this.lifecycle = lifecycle;
        this.avatars = avatars;
    }

    /** Upload/replace my profile photo. Raw image bytes; type comes from Content-Type. */
    @PutMapping(value = "/me/avatar", consumes = { MediaType.IMAGE_JPEG_VALUE, MediaType.IMAGE_PNG_VALUE, "image/webp", MediaType.IMAGE_GIF_VALUE })
    public ApiResponse<Map<String, Instant>> setAvatar(@AuthenticationPrincipal AuthenticatedUser me, HttpServletRequest req) throws IOException {
        // 23 Dec: animated GIFs may be up to 2 MB; the service applies the exact limit per type.
        long cap = AvatarService.MAX_GIF_BYTES;
        if (req.getContentLengthLong() > cap) throw new ApiException(ErrorCode.PAYLOAD_TOO_LARGE, "Profile photos must be under 2 MB.");
        try (InputStream in = req.getInputStream()) {
            byte[] data = in.readNBytes((int) cap + 1);
            if (data.length > cap) throw new ApiException(ErrorCode.PAYLOAD_TOO_LARGE, "Profile photos must be under 2 MB.");
            Instant at = avatars.setAvatar(me, req.getContentType(), data);
            // Saved (the service's transaction has committed): people who saved me see the new photo now.
            profileFanout.profileChanged(me.userId(), at);
            return ApiResponse.ok(Map.of("avatarUpdatedAt", at));
        }
    }

    @DeleteMapping("/me/avatar")
    public ApiResponse<Void> deleteAvatar(@AuthenticationPrincipal AuthenticatedUser me) {
        avatars.deleteAvatar(me);
        profileFanout.profileChanged(me.userId(), null);
        return ApiResponse.ok();
    }

    @GetMapping("/{id}/avatar")
    public ResponseEntity<byte[]> getAvatar(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id,
                                            @RequestHeader(value = "If-None-Match", required = false) String ifNoneMatch,
                                            @RequestParam(value = "optional", defaultValue = "false") boolean optional) {
        // 27 Dec: ?optional=1 (the web) gets 204 No Content when there is no photo (or it's hidden by privacy), instead
        // of a 404 that browsers print as a red console error. Without it the answer is unchanged (the phone).
        AvatarService.AvatarImage img;
        try { img = avatars.getAvatar(id, me == null ? null : me.userId()); }
        catch (com.exiwave.common.error.ApiException e) { if (optional && com.exiwave.common.error.ApiException.isNotFound(e)) return noPhoto(); throw e; }
        // Revalidate every time (ETag = the photo's timestamp). A 1-hour max-age made Android's HTTP cache
        // keep showing the OLD photo after someone changed it (rows 48–49); a 304 keeps it cheap.
        String etag = AvatarService.etagFor(img.updatedAt());
        if (AvatarService.notModified(ifNoneMatch, etag)) {
            return ResponseEntity.status(org.springframework.http.HttpStatus.NOT_MODIFIED).eTag(etag)
                    .cacheControl(CacheControl.noCache().cachePrivate()).build();
        }
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType(img.contentType()))
                .eTag(etag)
                .cacheControl(CacheControl.noCache().cachePrivate())
                .body(img.data());
    }

    @GetMapping("/me")
    public ApiResponse<MeView> me(@AuthenticationPrincipal AuthenticatedUser me) {
        return ApiResponse.ok(users.me(me));
    }

    @PatchMapping("/me")
    public ApiResponse<MeView> update(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody UpdateProfile req) {
        MeView out = users.updateProfile(me, req);
        // 28 Dec (tester row 29: "Phone number → Nobody takes too long to apply for others"): the change was only seen
        // when the other phones' cached profile expired (up to 10 minutes). Saved now: tell the people who saved me,
        // so they re-read my profile at once — number, About and name follow the new setting right away.
        if (seenByOthers(req)) profileFanout.profileChanged(me.userId(), out.avatarUpdatedAt());
        return ApiResponse.ok(out);
    }

    /** Does this change alter what other people see of me? (Group-add privacy alone doesn't.) */
    static boolean seenByOthers(UpdateProfile req) {
        return req.displayName() != null || req.about() != null || req.photoVisibility() != null
                || req.aboutVisibility() != null || req.phoneVisibility() != null || req.languages() != null;
    }

    @PutMapping("/me/username")
    public ApiResponse<java.util.Map<String, String>> setUsername(@AuthenticationPrincipal AuthenticatedUser me, @RequestBody java.util.Map<String, String> body) {
        String u = usernames.set(me, body.get("username"));
        return ApiResponse.ok(u == null ? java.util.Map.of() : java.util.Map.of("username", u));
    }

    @GetMapping("/username-available")
    public ApiResponse<java.util.Map<String, Boolean>> usernameAvailable(@AuthenticationPrincipal AuthenticatedUser me, @RequestParam String u) {
        return ApiResponse.ok(java.util.Map.of("available", usernames.available(me, u)));
    }

    @GetMapping("/by-username/{username}")
    public ApiResponse<com.exiwave.identity.dto.UserDtos.UsernameProfile> byUsername(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable String username) {
        return ApiResponse.ok(usernames.find(me, username));
    }

    @PostMapping("/me/change-number/request")
    public ApiResponse<java.util.Map<String, Object>> changeNumberRequest(@AuthenticationPrincipal AuthenticatedUser me, @RequestBody java.util.Map<String, String> body, jakarta.servlet.http.HttpServletRequest http) {
        return ApiResponse.ok(auth.requestChangeNumber(me, body.get("phoneNumber"), com.exiwave.common.crypto.Hashing.sha256Hex(String.valueOf(http.getRemoteAddr()))));
    }

    @PostMapping("/me/change-number/verify")
    public ApiResponse<java.util.Map<String, String>> changeNumberVerify(@AuthenticationPrincipal AuthenticatedUser me, @RequestBody java.util.Map<String, String> body) {
        return ApiResponse.ok(java.util.Map.of("phoneNumber", auth.verifyChangeNumber(me, body.get("phoneNumber"), body.get("code"))));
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

    static ResponseEntity<byte[]> noPhoto() {
        return ResponseEntity.noContent().cacheControl(CacheControl.noCache().cachePrivate()).build();
    }
}
