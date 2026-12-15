package com.exiwave.groups;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.groups.dto.GroupDtos.PublicGroupPreview;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.*;

/**
 * 15 Dec (tester TC9): the group invite link (https://www.exiwave.org/g/<token>) opened in a browser shows the group's
 * name and member count with "Open in the ExiWave app" — no login. Joining still happens in the app.
 */
@RestController
@RequestMapping("/api/v1/public/groups")
@Tag(name = "Groups")
public class PublicGroupController {
    private final GroupService groups;
    public PublicGroupController(GroupService groups) { this.groups = groups; }

    @GetMapping("/join/{token}")
    @Operation(summary = "Invite link preview for the website: group name, member count, approval needed (no login)")
    public ApiResponse<PublicGroupPreview> preview(@PathVariable String token, HttpServletRequest request) {
        return ApiResponse.ok(groups.publicPreview(token, request.getRemoteAddr()));
    }
}
