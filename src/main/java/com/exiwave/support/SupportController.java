package com.exiwave.support;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.api.PageResponse;
import com.exiwave.common.security.AuthenticatedUser;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.UUID;

@RestController
@Tag(name = "Help & reports")
public class SupportController {
    private final SupportService support;

    public SupportController(SupportService support) { this.support = support; }

    public record Reply(String text, boolean close) {}
    public record State(String state) {}

    @PostMapping("/api/v1/support/requests")
    @Operation(summary = "Ask ExiWave for help, or report a chat, group, circle or channel")
    public ApiResponse<SupportService.MyRequest> create(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody SupportService.NewRequest req) {
        return ApiResponse.ok("REPORT".equals(req.kind()) ? "Thanks for the report. Our team will review it." : "Thanks — our team will reply in your ExiWave chat.", support.create(me, req));
    }

    @GetMapping("/api/v1/support/requests")
    @Operation(summary = "My requests and their answers")
    public ApiResponse<List<SupportService.MyRequest>> mine(@AuthenticationPrincipal AuthenticatedUser me) {
        return ApiResponse.ok(support.mine(me));
    }

    @GetMapping("/api/v1/admin/support/requests")
    @Operation(summary = "Staff: help requests and reports (open first)")
    public ApiResponse<PageResponse<SupportService.AdminRequest>> list(@AuthenticationPrincipal AuthenticatedUser me, @RequestParam(required = false) String state,
                                                                       @RequestParam(required = false) String kind, @RequestParam(defaultValue = "0") int page,
                                                                       @RequestParam(defaultValue = "25") int size) {
        return ApiResponse.ok(support.list(me, state, kind, page, size));
    }

    @PostMapping("/api/v1/admin/support/requests/{id}/reply")
    @Operation(summary = "Staff: answer — sent to the person as a chat message from ExiWave")
    public ApiResponse<SupportService.AdminRequest> reply(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id, @RequestBody Reply req) {
        return ApiResponse.ok(support.reply(me, id, req.text(), req.close()));
    }

    @PostMapping("/api/v1/admin/support/requests/{id}/state")
    @Operation(summary = "Staff: close or reopen")
    public ApiResponse<SupportService.AdminRequest> state(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id, @RequestBody State req) {
        return ApiResponse.ok(support.setState(me, id, req.state()));
    }
}
