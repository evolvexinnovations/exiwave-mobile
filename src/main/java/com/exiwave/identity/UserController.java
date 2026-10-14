package com.exiwave.identity;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.identity.dto.UserDtos.*;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.time.Instant;
import java.util.Map;

@RestController
@RequestMapping("/api/v1/users")
@Tag(name = "Users")
public class UserController {
    private final UserService users;
    private final AccountLifecycleService lifecycle;

    public UserController(UserService users, AccountLifecycleService lifecycle) {
        this.users = users;
        this.lifecycle = lifecycle;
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
