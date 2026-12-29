package com.exiwave.notifications;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.security.AuthenticatedUser;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/notifications")
@Tag(name = "Notifications")
public class NotificationController {
    private final NotificationService notifications;

    public NotificationController(NotificationService notifications) {
        this.notifications = notifications;
    }

    @GetMapping("/preferences")
    public ApiResponse<NotificationService.PreferenceView> get(@AuthenticationPrincipal AuthenticatedUser me) {
        return ApiResponse.ok(notifications.preferences(me));
    }

    /** 28 Dec: my last 100 pushes and what the push service said about each (to find out why one didn't arrive). */
    @GetMapping("/push-log")
    public ApiResponse<java.util.List<NotificationService.PushLogEntry>> pushLog(@AuthenticationPrincipal AuthenticatedUser me) {
        return ApiResponse.ok(notifications.pushLog(me));
    }

    @PatchMapping("/preferences")
    public ApiResponse<NotificationService.PreferenceView> update(@AuthenticationPrincipal AuthenticatedUser me,
                                                                  @RequestBody NotificationService.UpdatePreferences req) {
        return ApiResponse.ok(notifications.updatePreferences(me, req));
    }
}
