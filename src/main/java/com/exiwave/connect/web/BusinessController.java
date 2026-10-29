package com.exiwave.connect.web;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.api.PageResponse;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.connect.business.BusinessAccountService;
import com.exiwave.connect.catalog.CatalogService;
import com.exiwave.connect.domain.ConnectEnums.CatalogItemType;
import com.exiwave.connect.domain.ConnectEnums.CatalogStatus;
import com.exiwave.connect.web.ConnectDtos.*;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.UUID;

/**
 * Milestone 1 of the conversational platform: business accounts, catalog items, the business directory app users
 * search, and the platform-admin verification controls. Org routes are authorized in the services (ConnectAccess).
 */
@RestController
@Tag(name = "ExiWave Connect — businesses & catalog")
public class BusinessController {
    private final BusinessAccountService businesses;
    private final CatalogService catalog;

    public BusinessController(BusinessAccountService businesses, CatalogService catalog) {
        this.businesses = businesses;
        this.catalog = catalog;
    }

    // ---- organization: business accounts
    @GetMapping("/api/v1/connect/orgs/{orgId}/business-accounts")
    public ApiResponse<List<BusinessAccountView>> list(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId) { return ApiResponse.ok(businesses.list(me, orgId)); }

    @PostMapping("/api/v1/connect/orgs/{orgId}/business-accounts")
    public ApiResponse<BusinessAccountView> create(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @Valid @RequestBody CreateBusinessAccount req) { return ApiResponse.ok(businesses.create(me, orgId, req)); }

    @GetMapping("/api/v1/connect/orgs/{orgId}/business-accounts/{id}")
    public ApiResponse<BusinessAccountView> get(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id) { return ApiResponse.ok(businesses.get(me, orgId, id)); }

    @PatchMapping("/api/v1/connect/orgs/{orgId}/business-accounts/{id}")
    public ApiResponse<BusinessAccountView> update(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id, @Valid @RequestBody UpdateBusinessAccount req) { return ApiResponse.ok(businesses.update(me, orgId, id, req)); }

    @PostMapping("/api/v1/connect/orgs/{orgId}/business-accounts/{id}/rotate-keys")
    public ApiResponse<BusinessAccountView> rotate(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id) { return ApiResponse.ok(businesses.rotateKeys(me, orgId, id)); }

    // ---- organization: catalog
    @GetMapping("/api/v1/connect/orgs/{orgId}/catalog/items")
    public ApiResponse<PageResponse<CatalogItemView>> items(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @RequestParam(required = false) String q,
                                                           @RequestParam(required = false) CatalogItemType type, @RequestParam(required = false) String category,
                                                           @RequestParam(required = false) CatalogStatus status, @RequestParam(defaultValue = "0") int page,
                                                           @RequestParam(defaultValue = "50") int size) {
        return ApiResponse.ok(catalog.list(me, orgId, q, type, category, status, page, size));
    }

    @PostMapping("/api/v1/connect/orgs/{orgId}/catalog/items")
    public ApiResponse<CatalogItemView> createItem(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @Valid @RequestBody SaveCatalogItem req) { return ApiResponse.ok(catalog.create(me, orgId, req)); }

    @GetMapping("/api/v1/connect/orgs/{orgId}/catalog/items/{id}")
    public ApiResponse<CatalogItemView> item(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id) { return ApiResponse.ok(catalog.get(me, orgId, id)); }

    @PutMapping("/api/v1/connect/orgs/{orgId}/catalog/items/{id}")
    public ApiResponse<CatalogItemView> updateItem(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id, @Valid @RequestBody SaveCatalogItem req) { return ApiResponse.ok(catalog.update(me, orgId, id, req)); }

    @DeleteMapping("/api/v1/connect/orgs/{orgId}/catalog/items/{id}")
    public ApiResponse<Void> deleteItem(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id) { catalog.delete(me, orgId, id); return ApiResponse.ok(null); }

    // ---- app users: directory
    @GetMapping("/api/v1/businesses")
    public ApiResponse<PageResponse<BusinessDirectoryEntry>> directory(@AuthenticationPrincipal AuthenticatedUser me, @RequestParam(required = false) String q,
                                                                      @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "20") int size) {
        return ApiResponse.ok(businesses.directory(me, q, page, size));
    }

    @GetMapping("/api/v1/businesses/{handle}")
    public ApiResponse<BusinessDirectoryEntry> byHandle(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable String handle) { return ApiResponse.ok(businesses.byHandle(me, handle)); }

    // ---- platform admin
    @GetMapping("/api/v1/admin/business-accounts")
    public ApiResponse<PageResponse<BusinessAccountView>> adminList(@AuthenticationPrincipal AuthenticatedUser me, @RequestParam(required = false) String q,
                                                                   @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "25") int size) {
        return ApiResponse.ok(businesses.adminList(me, q, page, size));
    }

    @PostMapping("/api/v1/admin/business-accounts/{id}/verify")
    public ApiResponse<BusinessAccountView> verify(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id, @RequestBody VerifyBusinessAccount req) { return ApiResponse.ok(businesses.verify(me, id, req.verified())); }

    @PostMapping("/api/v1/admin/business-accounts/{id}/suspend")
    public ApiResponse<BusinessAccountView> suspend(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) { return ApiResponse.ok(businesses.suspend(me, id, true)); }

    @PostMapping("/api/v1/admin/business-accounts/{id}/unsuspend")
    public ApiResponse<BusinessAccountView> unsuspend(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) { return ApiResponse.ok(businesses.suspend(me, id, false)); }
}
