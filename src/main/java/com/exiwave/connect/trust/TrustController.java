package com.exiwave.connect.trust;

import com.exiwave.circles.verification.VerificationPolicy;
import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.api.PageResponse;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.connect.trust.TrustDtos.*;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.UUID;

@RestController
@Tag(name = "ExiWave Connect — business verification & plans")
public class TrustController {
    private static final String BIZ = "/api/v1/connect/orgs/{orgId}/business-accounts/{businessId}";
    private static final String REQ = "/api/v1/connect/orgs/{orgId}/business-verification/requests/{requestId}";

    private final BusinessVerificationService verification;
    private final PlanService plans;
    private final WorkflowPlanService workflowPlans;
    @org.springframework.beans.factory.annotation.Autowired private ConnectSettings connectSettings;

    public TrustController(BusinessVerificationService verification, PlanService plans, WorkflowPlanService workflowPlans) {
        this.verification = verification;
        this.plans = plans;
        this.workflowPlans = workflowPlans;
    }

    // ---------------------------------------------------------------- owners (console)

    @GetMapping(BIZ + "/trust")
    @Operation(summary = "Tick, plan, open request, prices and what still blocks publishing")
    public ApiResponse<TrustOverview> overview(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID businessId) {
        return ApiResponse.ok(plans.overview(me, orgId, businessId));
    }

    @PostMapping(BIZ + "/verification/email")
    public ApiResponse<EmailSent> startEmail(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID businessId, @Valid @RequestBody EmailStart req) {
        return ApiResponse.ok(verification.startEmail(me, orgId, businessId, req.email(), req.category()));
    }

    @PostMapping(BIZ + "/verification/email/confirm")
    public ApiResponse<EmailSent> confirmEmail(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID businessId, @Valid @RequestBody EmailConfirm req) {
        return ApiResponse.ok(verification.confirmEmail(me, orgId, businessId, req.code()));
    }

    @PostMapping(BIZ + "/verification/requests")
    public ApiResponse<RequestView> start(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID businessId, @Valid @RequestBody CreateRequest req) {
        return ApiResponse.ok(verification.start(me, orgId, businessId, req));
    }

    @PutMapping(value = REQ + "/evidence", consumes = MediaType.APPLICATION_OCTET_STREAM_VALUE)
    @Operation(summary = "Attach a document (PDF, JPEG or PNG, ≤ 5 MB) as the raw request body")
    public ApiResponse<RequestView> addEvidence(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID requestId,
                                                @RequestParam String fileName, @RequestParam String type, HttpServletRequest http) throws IOException {
        if (http.getContentLengthLong() > VerificationPolicy.MAX_EVIDENCE_BYTES) throw new ApiException(ErrorCode.PAYLOAD_TOO_LARGE, "Each document must be 5 MB or smaller.");
        try (InputStream in = http.getInputStream()) {
            return ApiResponse.ok(verification.addEvidence(me, orgId, requestId, fileName, type, in.readNBytes(VerificationPolicy.MAX_EVIDENCE_BYTES + 1)));
        }
    }

    @DeleteMapping(REQ + "/evidence/{evidenceId}")
    public ApiResponse<RequestView> removeEvidence(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID requestId, @PathVariable UUID evidenceId) {
        return ApiResponse.ok(verification.removeEvidence(me, orgId, requestId, evidenceId));
    }

    @PostMapping(REQ + "/submit")
    @Operation(summary = "Submit for review — automatic fraud checks run first")
    public ApiResponse<RequestView> submit(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID requestId) {
        return ApiResponse.ok(verification.submit(me, orgId, requestId));
    }

    @PostMapping(REQ + "/respond")
    public ApiResponse<RequestView> respond(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID requestId, @Valid @RequestBody Respond req) {
        return ApiResponse.ok(verification.respond(me, orgId, requestId, req));
    }

    @PostMapping(REQ + "/withdraw")
    public ApiResponse<RequestView> withdraw(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID requestId) {
        return ApiResponse.ok(verification.withdraw(me, orgId, requestId));
    }

    @GetMapping("/api/v1/business-verification/requests/{requestId}/evidence/{evidenceId}")
    @Operation(summary = "Download a document — the organization's managers and reviewers only")
    public ResponseEntity<byte[]> evidence(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID requestId, @PathVariable UUID evidenceId) {
        TrustRecords.Evidence e = verification.evidenceFor(me, requestId, evidenceId);
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename(e.getFileName(), StandardCharsets.UTF_8).build().toString())
                .header(HttpHeaders.CACHE_CONTROL, "no-store")
                .header("X-Content-Type-Options", "nosniff")
                .contentType(MediaType.parseMediaType(e.getContentType()))
                .body(e.getData());
    }

    @PostMapping(BIZ + "/plan/orders")
    @Operation(summary = "Start a plan payment (amount from the server's price list)")
    public ApiResponse<OrderView> order(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID businessId, @Valid @RequestBody CreateOrder req) {
        return ApiResponse.ok(plans.createOrder(me, orgId, businessId, req));
    }

    @PostMapping(BIZ + "/plan/confirm")
    @Operation(summary = "Confirm a payment with Razorpay's checkout signature")
    public ApiResponse<TrustOverview> confirm(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID businessId, @Valid @RequestBody ConfirmPayment req) {
        return ApiResponse.ok(plans.confirm(me, orgId, businessId, req));
    }

    // ---------------------------------------------------------------- workflow months (pricing v2)

    @GetMapping("/api/v1/connect/orgs/{orgId}/workflows/{workflowId}/plan")
    @Operation(summary = "A workflow's size band, monthly price and paid month")
    public ApiResponse<WorkflowPlanView> workflowPlan(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID workflowId) {
        return ApiResponse.ok(workflowPlans.view(me, orgId, workflowId));
    }

    @PostMapping("/api/v1/connect/orgs/{orgId}/workflows/{workflowId}/plan/orders")
    @Operation(summary = "Start a workflow payment (next month, or the upgrade difference; amount from the server's prices)")
    public ApiResponse<OrderView> workflowOrder(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID workflowId) {
        return ApiResponse.ok(workflowPlans.createOrder(me, orgId, workflowId));
    }

    @PostMapping("/api/v1/connect/orgs/{orgId}/workflows/{workflowId}/plan/confirm")
    public ApiResponse<WorkflowPlanView> workflowConfirm(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID workflowId,
                                                         @Valid @RequestBody ConfirmPayment req) {
        return ApiResponse.ok(workflowPlans.confirm(me, orgId, workflowId, req));
    }

    @PostMapping("/api/v1/connect/orgs/{orgId}/workflows/{workflowId}/plan/trial")
    @Operation(summary = "Start the organization's one free trial on this workflow (when ExiWave offers one)")
    public ApiResponse<WorkflowPlanView> workflowTrial(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID workflowId) {
        return ApiResponse.ok(workflowPlans.startTrial(me, orgId, workflowId));
    }

    @GetMapping("/api/v1/connect/review-times")
    @Operation(summary = "How long business verification reviews took lately (median, last 90 days)")
    public ApiResponse<ReviewTimes> reviewTimes() {
        return ApiResponse.ok(connectSettings.reviewTimes());
    }

    @GetMapping("/api/v1/admin/connect-settings")
    @Operation(summary = "Super administrators: Connect platform settings (first-workflow free trial days)")
    public ApiResponse<java.util.Map<String, Object>> settings(@AuthenticationPrincipal AuthenticatedUser me) {
        return ApiResponse.ok(connectSettings.adminView(me));
    }

    public record TrialDays(@jakarta.validation.constraints.Min(0) @jakarta.validation.constraints.Max(30) int days, @jakarta.validation.constraints.NotBlank String reason) {}

    @PutMapping("/api/v1/admin/connect-settings/workflow-trial-days")
    @Operation(summary = "Super administrators: free trial for an organization's first workflow, in days (0 = off). Audited.")
    public ApiResponse<java.util.Map<String, Object>> trialDays(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody TrialDays req) {
        return ApiResponse.ok(connectSettings.setTrialDays(me, req.days(), req.reason()));
    }

    @PostMapping("/api/v1/admin/workflows/{workflowId}/plan/complimentary")
    @Operation(summary = "Super administrators: give workflow months without payment (audited)")
    public ApiResponse<WorkflowPlanView> workflowComplimentary(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID workflowId,
                                                               @Valid @RequestBody WorkflowComplimentary req) {
        return ApiResponse.ok(workflowPlans.complimentary(me, workflowId, req));
    }

    // ---------------------------------------------------------------- Razorpay (no session; signed)

    @PostMapping("/api/v1/public/billing/razorpay/webhook")
    public ApiResponse<String> webhook(@RequestHeader(value = "X-Razorpay-Signature", required = false) String signature, @RequestBody(required = false) String body) {
        return ApiResponse.ok(plans.webhook(body, signature));
    }

    // ---------------------------------------------------------------- app users

    @PostMapping("/api/v1/businesses/by-user/{userId}/report")
    @Operation(summary = "Report a business (scam, impersonation, spam, abuse)")
    public ApiResponse<ReportView> report(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID userId, @Valid @RequestBody ReportBusiness req) {
        return ApiResponse.ok(verification.report(me, userId, req));
    }

    // ---------------------------------------------------------------- reviewers

    @GetMapping("/api/v1/admin/business-verification/summary")
    public ApiResponse<Summary> summary(@AuthenticationPrincipal AuthenticatedUser me) { return ApiResponse.ok(verification.summary(me)); }

    @GetMapping("/api/v1/admin/business-verification/requests")
    public ApiResponse<PageResponse<QueueItem>> queue(@AuthenticationPrincipal AuthenticatedUser me, @RequestParam(required = false) String status,
                                                      @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "25") int size) {
        return ApiResponse.ok(verification.queue(me, status, page, size));
    }

    @GetMapping("/api/v1/admin/business-verification/requests/{requestId}")
    public ApiResponse<ReviewDetail> detail(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID requestId) {
        return ApiResponse.ok(verification.detail(me, requestId));
    }

    @PostMapping("/api/v1/admin/business-verification/requests/{requestId}/approve")
    public ApiResponse<ReviewDetail> approve(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID requestId, @Valid @RequestBody Approve req) {
        return ApiResponse.ok(verification.approve(me, requestId, req));
    }

    @PostMapping("/api/v1/admin/business-verification/requests/{requestId}/reject")
    public ApiResponse<ReviewDetail> reject(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID requestId, @Valid @RequestBody Decision req) {
        return ApiResponse.ok(verification.reject(me, requestId, req));
    }

    @PostMapping("/api/v1/admin/business-verification/requests/{requestId}/request-info")
    public ApiResponse<ReviewDetail> requestInfo(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID requestId, @Valid @RequestBody AskInfo req) {
        return ApiResponse.ok(verification.requestInfo(me, requestId, req));
    }

    @PostMapping("/api/v1/admin/business-accounts/{businessId}/tick/{action}")
    @Operation(summary = "suspend | reinstate | revoke a business's tick")
    public ApiResponse<TickView> tickAction(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID businessId, @PathVariable String action, @Valid @RequestBody TickAction req) {
        return ApiResponse.ok(verification.tickAction(me, businessId, action, req));
    }

    @GetMapping("/api/v1/admin/business-accounts/{businessId}/tick/history")
    public ApiResponse<List<HistoryEntry>> history(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID businessId) {
        return ApiResponse.ok(verification.history(me, businessId));
    }

    @PostMapping("/api/v1/admin/business-accounts/{businessId}/plan/complimentary")
    @Operation(summary = "Super administrators: give a plan without payment (audited)")
    public ApiResponse<PaymentView> complimentary(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID businessId, @Valid @RequestBody Complimentary req) {
        return ApiResponse.ok(plans.complimentary(me, businessId, req));
    }
}
