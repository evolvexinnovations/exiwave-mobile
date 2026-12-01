package com.exiwave.connect.analytics;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.security.AuthenticatedUser;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.time.Instant;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/connect/orgs/{orgId}/analytics")
@Tag(name = "ExiWave Connect — business analytics")
public class BusinessAnalyticsController {
    private final BusinessAnalytics analytics;

    public BusinessAnalyticsController(BusinessAnalytics analytics) { this.analytics = analytics; }

    @GetMapping
    public ApiResponse<BusinessAnalytics.Report> report(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId,
                                                        @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) Instant from,
                                                        @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) Instant to,
                                                        @RequestParam(defaultValue = "day") String granularity, @RequestParam(required = false) UUID departmentId,
                                                        @RequestParam(required = false) UUID agentId, @RequestParam(required = false) UUID workflowId) {
        return ApiResponse.ok(analytics.report(me, orgId, from, to, granularity, departmentId, agentId, workflowId));
    }
}
