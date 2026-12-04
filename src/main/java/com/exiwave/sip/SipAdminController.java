package com.exiwave.sip;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.security.AuthenticatedUser;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;
import java.util.UUID;

/** Admin Console → Security. Platform role for reading; super admin for policy, retention and restrictions. */
@RestController
@RequestMapping("/api/v1/admin/sip")
@Tag(name = "Security admin (EXI-SIP)")
public class SipAdminController {
    private final SipAdminService admin;
    private final TrustService trust;
    private final UrlReputationService urls;

    public SipAdminController(SipAdminService admin, TrustService trust, UrlReputationService urls) {
        this.admin = admin;
        this.trust = trust;
        this.urls = urls;
    }

    @GetMapping("/dashboard")
    @Operation(summary = "KPIs and charts; filter by days, country, risk and kind")
    public ApiResponse<SipAdminService.Dashboard> dashboard(@AuthenticationPrincipal AuthenticatedUser me, @RequestParam(required = false) Integer days,
                                                            @RequestParam(required = false) String country, @RequestParam(required = false) String risk,
                                                            @RequestParam(required = false) String kind) {
        return ApiResponse.ok(admin.dashboard(me, SipAdminService.Filter.of(days, country, risk, kind)));
    }

    @GetMapping("/detections")
    public ApiResponse<List<Map<String, Object>>> detections(@AuthenticationPrincipal AuthenticatedUser me, @RequestParam(required = false) Integer days,
                                                             @RequestParam(required = false) String country, @RequestParam(required = false) String risk,
                                                             @RequestParam(required = false) String kind, @RequestParam(defaultValue = "100") int limit) {
        return ApiResponse.ok(admin.detections(me, SipAdminService.Filter.of(days, country, risk, kind), limit));
    }

    @GetMapping("/incidents")
    public ApiResponse<List<Map<String, Object>>> incidents(@AuthenticationPrincipal AuthenticatedUser me, @RequestParam(required = false) String state,
                                                            @RequestParam(defaultValue = "100") int limit) {
        return ApiResponse.ok(admin.incidents(me, state, limit));
    }

    @GetMapping("/incidents/{id}")
    public ApiResponse<SipAdminService.IncidentDetail> incident(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) {
        return ApiResponse.ok(admin.incident(me, id));
    }

    @PatchMapping("/incidents/{id}")
    @Operation(summary = "Change state / take it / resolve — reason required, audited")
    public ApiResponse<SipAdminService.IncidentDetail> updateIncident(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id,
                                                                      @RequestBody SipAdminService.IncidentUpdate req) {
        return ApiResponse.ok(admin.updateIncident(me, id, req));
    }

    @GetMapping("/reports")
    public ApiResponse<List<Map<String, Object>>> reports(@AuthenticationPrincipal AuthenticatedUser me, @RequestParam(required = false) String state,
                                                          @RequestParam(defaultValue = "100") int limit) {
        return ApiResponse.ok(admin.reports(me, state, limit));
    }

    @GetMapping("/reports/{id}/evidence")
    @Operation(summary = "Open the text a reporter chose to share — reason required, audited")
    public ApiResponse<Map<String, Object>> evidence(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id, @RequestParam String reason) {
        return ApiResponse.ok(admin.evidence(me, id, reason));
    }

    @PostMapping("/reports/{id}/decision")
    public ApiResponse<Map<String, Object>> decide(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id, @RequestBody SipAdminService.ReportDecision req) {
        return ApiResponse.ok(admin.decide(me, id, req));
    }

    @GetMapping("/policies")
    @Operation(summary = "Every security feature with ON/OFF, mode and settings (the configuration wizard)")
    public ApiResponse<List<SipPolicies.PolicyView>> policies(@AuthenticationPrincipal AuthenticatedUser me) {
        return ApiResponse.ok(admin.policies(me));
    }

    @PutMapping("/policies/{key}")
    @Operation(summary = "Super admin: save one feature's settings — reason required, audited")
    public ApiResponse<List<SipPolicies.PolicyView>> savePolicy(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable String key,
                                                               @RequestBody SipAdminService.PolicySave req) {
        return ApiResponse.ok(admin.savePolicy(me, key, req));
    }

    @DeleteMapping("/policies/{key}")
    @Operation(summary = "Super admin: back to the built-in default")
    public ApiResponse<List<SipPolicies.PolicyView>> resetPolicy(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable String key, @RequestParam String reason) {
        return ApiResponse.ok(admin.resetPolicy(me, key, reason));
    }

    @GetMapping("/retention")
    public ApiResponse<List<Map<String, Object>>> retention(@AuthenticationPrincipal AuthenticatedUser me) {
        return ApiResponse.ok(admin.retention(me));
    }

    public record RetentionSave(Map<String, Integer> days, String reason) {}

    @PutMapping("/retention")
    public ApiResponse<List<Map<String, Object>>> saveRetention(@AuthenticationPrincipal AuthenticatedUser me, @RequestBody RetentionSave req) {
        return ApiResponse.ok(admin.saveRetention(me, req.days(), req.reason()));
    }

    @GetMapping("/audit")
    public ApiResponse<List<Map<String, Object>>> audit(@AuthenticationPrincipal AuthenticatedUser me, @RequestParam(defaultValue = "200") int limit) {
        return ApiResponse.ok(admin.auditLog(me, limit));
    }

    @GetMapping("/trust")
    @Operation(summary = "Look up a Trust ID (or user id) — reason required, audited")
    public ApiResponse<TrustService.AdminTrustView> trust(@AuthenticationPrincipal AuthenticatedUser me, @RequestParam String q, @RequestParam String reason) {
        return ApiResponse.ok(trust.adminLookup(me, q, reason));
    }

    public record Classify(@NotBlank @Size(max = 16) String classification, String reason) {}

    @PutMapping("/trust/{userId}/classification")
    @Operation(summary = "Reviewer decision (RESTRICTED/SUSPICIOUS need super admin; AUTO hands back to the rules)")
    public ApiResponse<TrustService.TrustView> classify(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID userId, @Valid @RequestBody Classify req) {
        return ApiResponse.ok(trust.setClassification(me, userId, req.classification(), req.reason()));
    }

    @GetMapping("/urls")
    public ApiResponse<List<UrlReputationService.Entry>> urls(@AuthenticationPrincipal AuthenticatedUser me, @RequestParam(defaultValue = "200") int limit) {
        return ApiResponse.ok(urls.list(me, limit, null));
    }

    public record UrlAdd(@NotBlank @Size(max = 2000) String address, String kind, String verdict, String category, @Size(max = 300) String note, Integer days) {}

    @PostMapping("/urls")
    public ApiResponse<UrlReputationService.Entry> addUrl(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody UrlAdd req) {
        return ApiResponse.ok(urls.add(me, req.address(), req.kind(), req.verdict(), req.category(), req.note(), req.days()));
    }

    @DeleteMapping("/urls/{id}")
    public ApiResponse<Map<String, Boolean>> removeUrl(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) {
        return ApiResponse.ok(Map.of("removed", urls.remove(me, id)));
    }
}
