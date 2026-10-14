package com.exiwave.abuse;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.security.AuthenticatedUser;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/reports")
@Tag(name = "Abuse reports")
public class AbuseController {
    private final AbuseService abuse;

    public AbuseController(AbuseService abuse) {
        this.abuse = abuse;
    }

    @PostMapping
    public ApiResponse<AbuseService.ReportView> report(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody AbuseService.ReportRequest req) {
        return ApiResponse.ok("Thanks for the report. Our team will review it.", abuse.report(me, req));
    }
}
