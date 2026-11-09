package com.exiwave.connect.pricing;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.security.AuthenticatedUser;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@Tag(name = "Connect pricing")
public class PricingController {
    private final PricingService pricing;

    public PricingController(PricingService pricing) { this.pricing = pricing; }

    @GetMapping("/api/v1/connect/pricing")
    @Operation(summary = "Verification subscription prices and workflow size bands")
    public ApiResponse<PricingService.Pricing> pricing() { return ApiResponse.ok(pricing.pricing()); }

    @GetMapping("/api/v1/admin/pricing")
    public ApiResponse<PricingService.Pricing> adminPricing(@AuthenticationPrincipal AuthenticatedUser me) { return ApiResponse.ok(pricing.adminPricing(me)); }

    @PutMapping("/api/v1/admin/pricing/{code}")
    @Operation(summary = "Super administrators: change a price or a band's maximum (audited)")
    public ApiResponse<PricingService.Pricing> update(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable String code,
                                                      @Valid @RequestBody PricingService.UpdatePrice req) {
        return ApiResponse.ok(pricing.update(me, code, req));
    }
}
