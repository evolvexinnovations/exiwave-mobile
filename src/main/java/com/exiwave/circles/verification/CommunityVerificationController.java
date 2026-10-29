package com.exiwave.circles.verification;

import com.exiwave.circles.verification.VerificationDtos.*;
import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.api.PageResponse;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import com.exiwave.common.security.AuthenticatedUser;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

@RestController
@Tag(name = "Community verification", description = "Sector badges and the verification request / review workflow")
public class CommunityVerificationController {
    private final CommunityVerificationService service;
    private final WorkEmailVerificationService workEmail;

    public CommunityVerificationController(CommunityVerificationService service, WorkEmailVerificationService workEmail) { this.service = service; this.workEmail = workEmail; }

    // ---------------------------------------------------------------- community managers

    @GetMapping("/api/v1/circles/{circleId}/verification")
    @Operation(summary = "The community's badge (any member), plus the latest request for its owner/moderators")
    public ApiResponse<CommunityVerification> community(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID circleId) {
        return ApiResponse.ok(service.community(me, circleId));
    }

    @PostMapping("/api/v1/circles/{circleId}/verification/email")
    @Operation(summary = "Verify with an official work email: sends a 6-digit code (personal mailboxes are refused; government/education need official domains)")
    public ApiResponse<WorkEmailVerificationService.StartResult> emailStart(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID circleId, @Valid @RequestBody WorkEmailStart req) {
        return ApiResponse.ok(workEmail.start(me, circleId, req.email(), req.orgName()));
    }

    @PostMapping("/api/v1/circles/{circleId}/verification/email/confirm")
    @Operation(summary = "Confirm the emailed code; grants the sector badge (Organization Verified)")
    public ApiResponse<CommunityVerification> emailConfirm(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID circleId, @Valid @RequestBody WorkEmailConfirm req) {
        return ApiResponse.ok(workEmail.confirm(me, circleId, req.code()));
    }

    @PostMapping("/api/v1/circles/{circleId}/verification/requests")
    @Operation(summary = "Start a verification request (draft). Add documents, then submit.")
    public ApiResponse<RequestView> start(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID circleId, @Valid @RequestBody CreateRequest req) {
        return ApiResponse.ok(service.start(me, circleId, req));
    }

    @PutMapping(value = "/api/v1/verification/requests/{requestId}/evidence", consumes = MediaType.APPLICATION_OCTET_STREAM_VALUE)
    @Operation(summary = "Attach a supporting document (PDF, JPEG or PNG, ≤ 5 MB) as the raw request body")
    public ApiResponse<RequestView> addEvidence(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID requestId,
                                                @RequestParam String fileName, @RequestParam String type, HttpServletRequest http) throws IOException {
        if (http.getContentLengthLong() > VerificationPolicy.MAX_EVIDENCE_BYTES) throw new ApiException(ErrorCode.PAYLOAD_TOO_LARGE, "Each document must be 5 MB or smaller.");
        try (InputStream in = http.getInputStream()) {
            byte[] data = in.readNBytes(VerificationPolicy.MAX_EVIDENCE_BYTES + 1);
            return ApiResponse.ok(service.addEvidence(me, requestId, fileName, type, data));
        }
    }

    @DeleteMapping("/api/v1/verification/requests/{requestId}/evidence/{evidenceId}")
    public ApiResponse<RequestView> removeEvidence(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID requestId, @PathVariable UUID evidenceId) {
        return ApiResponse.ok(service.removeEvidence(me, requestId, evidenceId));
    }

    @GetMapping("/api/v1/verification/requests/{requestId}/evidence/{evidenceId}")
    @Operation(summary = "Download a document — the community's managers and reviewers only")
    public ResponseEntity<byte[]> evidence(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID requestId, @PathVariable UUID evidenceId) {
        VerificationEvidence e = service.evidenceFor(me, requestId, evidenceId);
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename(e.getFileName(), StandardCharsets.UTF_8).build().toString())
                .header(HttpHeaders.CACHE_CONTROL, "no-store")
                .header("X-Content-Type-Options", "nosniff")
                .contentType(MediaType.parseMediaType(e.getContentType()))
                .body(e.getData());
    }

    @PostMapping("/api/v1/verification/requests/{requestId}/submit")
    public ApiResponse<RequestView> submit(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID requestId) { return ApiResponse.ok(service.submit(me, requestId)); }

    @PostMapping("/api/v1/verification/requests/{requestId}/respond")
    public ApiResponse<RequestView> respond(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID requestId, @Valid @RequestBody RespondRequest req) {
        return ApiResponse.ok(service.respond(me, requestId, req));
    }

    @PostMapping("/api/v1/verification/requests/{requestId}/withdraw")
    public ApiResponse<RequestView> withdraw(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID requestId) { return ApiResponse.ok(service.withdraw(me, requestId)); }

    @GetMapping("/api/v1/verification/roles")
    @Operation(summary = "Whether the signed-in user is a verification reviewer / administrator")
    public ApiResponse<RolesView> roles(@AuthenticationPrincipal AuthenticatedUser me) { return ApiResponse.ok(service.myRoles(me)); }

    // ---------------------------------------------------------------- reviewers (role checked in the service)

    @GetMapping("/api/v1/admin/verification/summary")
    public ApiResponse<Summary> summary(@AuthenticationPrincipal AuthenticatedUser me) { return ApiResponse.ok(service.summary(me)); }

    @GetMapping("/api/v1/admin/verification/requests")
    public ApiResponse<PageResponse<ReviewQueueItem>> queue(@AuthenticationPrincipal AuthenticatedUser me,
                                                            @RequestParam(required = false) String status, @RequestParam(required = false) String sector,
                                                            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) Instant from,
                                                            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) Instant to,
                                                            @RequestParam(required = false) String q,
                                                            @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "20") int size) {
        return ApiResponse.ok(service.queue(me, status, sector, from, to, q, page, size));
    }

    @GetMapping("/api/v1/admin/verification/requests/{requestId}")
    public ApiResponse<ReviewDetail> detail(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID requestId) { return ApiResponse.ok(service.detail(me, requestId)); }

    @PostMapping("/api/v1/admin/verification/requests/{requestId}/approve")
    public ApiResponse<ReviewDetail> approve(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID requestId, @Valid @RequestBody ApproveRequest req) {
        return ApiResponse.ok(service.approve(me, requestId, req));
    }

    @PostMapping("/api/v1/admin/verification/requests/{requestId}/reject")
    public ApiResponse<ReviewDetail> reject(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID requestId, @Valid @RequestBody DecisionRequest req) {
        return ApiResponse.ok(service.reject(me, requestId, req));
    }

    @PostMapping("/api/v1/admin/verification/requests/{requestId}/request-info")
    public ApiResponse<ReviewDetail> requestInfo(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID requestId, @Valid @RequestBody InfoRequest req) {
        return ApiResponse.ok(service.requestInfo(me, requestId, req));
    }

    @PostMapping("/api/v1/admin/verification/communities/{circleId}/{action:suspend|reinstate|revoke|reconfirm}")
    public ApiResponse<BadgeView> communityAction(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID circleId, @PathVariable String action,
                                                  @Valid @RequestBody CommunityAction req) {
        return ApiResponse.ok(service.communityAction(me, circleId, action, req));
    }

    @GetMapping("/api/v1/admin/verification/communities/{circleId}/history")
    public ApiResponse<List<HistoryEntry>> history(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID circleId) {
        return ApiResponse.ok(service.history(me, circleId));
    }
}
