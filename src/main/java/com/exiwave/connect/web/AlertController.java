package com.exiwave.connect.web;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.api.PageResponse;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.connect.alerts.AlertService;
import com.exiwave.connect.alerts.AlertService.*;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.UUID;

/** Milestone 6: security alerts and customer links (console), plus the machine endpoints for the business's systems. */
@RestController
@Tag(name = "ExiWave Connect — security alerts")
public class AlertController {
    private final AlertService alerts;

    public AlertController(AlertService alerts) { this.alerts = alerts; }

    @GetMapping("/api/v1/connect/orgs/{orgId}/alerts")
    public ApiResponse<PageResponse<AlertView>> list(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @RequestParam(required = false) String status,
                                                     @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "25") int size) {
        return ApiResponse.ok(alerts.list(me, orgId, status, page, size));
    }

    @GetMapping("/api/v1/connect/orgs/{orgId}/customer-links")
    public ApiResponse<PageResponse<LinkView>> links(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId,
                                                     @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "25") int size) {
        return ApiResponse.ok(alerts.links(me, orgId, page, size));
    }

    @PostMapping("/api/v1/connect/orgs/{orgId}/customer-links/codes")
    public ApiResponse<LinkCode> code(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @Valid @RequestBody IssueCode req) {
        return ApiResponse.ok(alerts.issueFromConsole(me, orgId, req));
    }

    @PostMapping("/api/v1/connect/orgs/{orgId}/customer-links/{id}/revoke")
    public ApiResponse<Void> revoke(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id) {
        alerts.revoke(me, orgId, id);
        return ApiResponse.ok(null);
    }

    // ---- machine-to-machine (organization API key)
    @PostMapping("/api/v1/public/connect/customer-links/codes")
    public ApiResponse<LinkCode> publicCode(@RequestHeader(value = "X-ExiWave-Key", required = false) String key, @Valid @RequestBody IssueCode req) {
        return ApiResponse.ok(alerts.issueFromApi(key, req));
    }

    @GetMapping("/api/v1/public/connect/alerts/{id}")
    public ApiResponse<AlertView> publicAlert(@RequestHeader(value = "X-ExiWave-Key", required = false) String key, @PathVariable UUID id) {
        return ApiResponse.ok(alerts.getFromApi(key, id));
    }
}
