package com.exiwave.identity;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.security.AuthenticatedUser;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.UUID;

/** 23 Dec (Group settings → Who can add me to groups → "My contacts except…"). */
@RestController
@RequestMapping("/api/v1/users/me/group-add-exceptions")
@Tag(name = "Users")
public class GroupAddExceptionsController {
    private final ProfilePrivacyService privacy;

    public GroupAddExceptionsController(ProfilePrivacyService privacy) { this.privacy = privacy; }

    public record SetExceptions(List<UUID> userIds) {}

    @GetMapping
    public ApiResponse<List<UUID>> list(@AuthenticationPrincipal AuthenticatedUser me) { return ApiResponse.ok(privacy.groupAddExceptions(me.userId())); }

    @PutMapping
    public ApiResponse<List<UUID>> set(@AuthenticationPrincipal AuthenticatedUser me, @RequestBody SetExceptions req) {
        return ApiResponse.ok(privacy.setGroupAddExceptions(me.userId(), req.userIds()));
    }
}
