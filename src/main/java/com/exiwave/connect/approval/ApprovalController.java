package com.exiwave.connect.approval;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.api.PageResponse;
import com.exiwave.common.security.AuthenticatedUser;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.UUID;

/** Approvals inside an organization's workspace. Approvers decide here; owners and admins also see all open and past ones. */
@RestController
@RequestMapping("/api/v1/connect/orgs/{orgId}/approvals")
public class ApprovalController {
    private final ApprovalService approvals;
    public ApprovalController(ApprovalService approvals) { this.approvals = approvals; }

    @GetMapping
    public ApiResponse<PageResponse<ApprovalService.ApprovalView>> list(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId,
                                                                       @RequestParam(defaultValue = "mine") String scope, @RequestParam(defaultValue = "0") int page,
                                                                       @RequestParam(defaultValue = "25") int size) {
        return ApiResponse.ok(approvals.list(me, orgId, scope, page, size));
    }
    @GetMapping("/counts") public ApiResponse<ApprovalService.Counts> counts(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId) { return ApiResponse.ok(approvals.counts(me, orgId)); }
    @GetMapping("/{id}") public ApiResponse<ApprovalService.ApprovalView> get(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id) { return ApiResponse.ok(approvals.get(me, orgId, id)); }
    @PostMapping("/{id}/decision") public ApiResponse<ApprovalService.ApprovalView> decide(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id,
                                                                                          @RequestBody ApprovalService.DecisionRequest req) { return ApiResponse.ok(approvals.decide(me, orgId, id, req)); }
    @PostMapping("/{id}/delegate") public ApiResponse<ApprovalService.ApprovalView> delegate(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id,
                                                                                            @RequestBody ApprovalService.DelegateRequest req) { return ApiResponse.ok(approvals.delegate(me, orgId, id, req)); }
}
