package com.exiwave.connect.industry;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.connect.industry.IndustryCatalogService.*;
import com.exiwave.connect.org.OrganizationService;
import com.exiwave.connect.web.ConnectDtos.OrgView;
import com.exiwave.connect.web.ConnectDtos.RegisterBusiness;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@Tag(name = "ExiWave Connect — industries & business registration")
public class IndustryController {
    private final IndustryCatalogService industries;
    private final OrganizationService orgs;

    public IndustryController(IndustryCatalogService industries, OrganizationService orgs) {
        this.industries = industries;
        this.orgs = orgs;
    }

    @GetMapping("/api/v1/connect/industries")
    @Operation(summary = "Active sectors with their sub-industries")
    public ApiResponse<List<IndustryView>> tree() { return ApiResponse.ok(industries.tree(false)); }

    @PostMapping("/api/v1/connect/register")
    @Operation(summary = "Register your business: creates an organization owned by the caller")
    public ApiResponse<OrgView> register(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody RegisterBusiness req) {
        return ApiResponse.ok(orgs.register(me, req));
    }

    @GetMapping("/api/v1/admin/industries")
    public ApiResponse<List<IndustryView>> adminTree(@AuthenticationPrincipal AuthenticatedUser me) { return ApiResponse.ok(industries.adminTree(me)); }

    @PostMapping("/api/v1/admin/industries")
    public ApiResponse<IndustryView> create(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody SaveIndustry req) {
        return ApiResponse.ok(industries.create(me, req));
    }

    @PatchMapping("/api/v1/admin/industries/{code}")
    public ApiResponse<IndustryView> update(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable String code, @Valid @RequestBody UpdateIndustry req) {
        return ApiResponse.ok(industries.update(me, code, req));
    }
}
