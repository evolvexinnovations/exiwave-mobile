package com.exiwave.identity;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.security.AuthenticatedUser;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

/**
 * Device linking (WhatsApp-Web-style). `/start` and `/claim` are unauthenticated (the web client has
 * no session yet); `/approve` requires the primary device's session.
 */
@RestController
@RequestMapping("/api/v1/link")
@Tag(name = "DeviceLink", description = "Link a web/companion device by QR or code")
public class DeviceLinkController {
    private final DeviceLinkService links;

    public DeviceLinkController(DeviceLinkService links) {
        this.links = links;
    }

    /** Web client begins a link; shows the returned QR payload and code, keeps claimToken secret. */
    @PostMapping("/start")
    public ApiResponse<DeviceLinkService.StartResult> start(HttpServletRequest http) {
        String ua = http.getHeader("User-Agent");
        if (ua != null && ua.length() > 512) ua = ua.substring(0, 512);
        return ApiResponse.ok(links.start(AuthController.ipHash(http), ua));
    }

    /** Primary device approves a scanned/entered link. */
    @PostMapping("/approve")
    public ApiResponse<DeviceLinkService.ApprovedView> approve(@AuthenticationPrincipal AuthenticatedUser me,
                                                               @Valid @RequestBody DeviceLinkService.ApproveRequest req) {
        return ApiResponse.ok(links.approve(me, req));
    }

    /** Web client polls to collect its session once approved. */
    @PostMapping("/claim")
    public ApiResponse<DeviceLinkService.ClaimResult> claim(@Valid @RequestBody DeviceLinkService.ClaimRequest req) {
        return ApiResponse.ok(links.claim(req));
    }
}
