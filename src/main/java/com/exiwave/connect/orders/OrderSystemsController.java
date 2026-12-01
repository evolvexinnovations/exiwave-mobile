package com.exiwave.connect.orders;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.connect.web.ConnectDtos.ConnectorView;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.time.Duration;
import java.util.UUID;

@RestController
@Tag(name = "ExiWave Connect — order systems")
@RequestMapping("/api/v1/connect/orgs/{orgId}/order-systems")
public class OrderSystemsController {
    private final OrderSystems orders;
    private final RateLimiter rateLimiter;

    public OrderSystemsController(OrderSystems orders, RateLimiter rateLimiter) { this.orders = orders; this.rateLimiter = rateLimiter; }

    public record TestRequest(@NotBlank @Size(max = 60) String orderNumber) {}

    @PostMapping
    @Operation(summary = "Connect Shopify, WooCommerce, Shiprocket or other order software (stored as an HTTP connector with a preset)")
    public ApiResponse<ConnectorView> connect(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @Valid @RequestBody OrderSystems.ConnectRequest req) {
        return ApiResponse.ok(orders.connect(me, orgId, req));
    }

    @PostMapping("/{connectorId}/test")
    @Operation(summary = "Look up one real order and show what a customer would be told")
    public ApiResponse<OrderSystems.Lookup> test(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID connectorId,
                                                 @Valid @RequestBody TestRequest req) {
        rateLimiter.check("orders:test:" + me.userId(), 30, Duration.ofMinutes(1));
        return ApiResponse.ok(orders.test(me, orgId, connectorId, req.orderNumber()));
    }

    public record TryRequest(@NotBlank @Size(max = 300) String path, @NotBlank @Size(max = 100) String answer) {}

    @PostMapping("/{connectorId}/try-lookup")
    @Operation(summary = "Look it up in my system: ask the connected system once with a sample answer and list the fields it returns")
    public ApiResponse<OrderSystems.TryResult> tryLookup(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID connectorId,
                                                         @Valid @RequestBody TryRequest req) {
        rateLimiter.check("orders:test:" + me.userId(), 30, Duration.ofMinutes(1));
        return ApiResponse.ok(orders.tryLookup(me, orgId, connectorId, req.path(), req.answer()));
    }

    @PutMapping("/{connectorId}/fields")
    @Operation(summary = "Other software: which fields hold the status, tracking link and expected date")
    public ApiResponse<ConnectorView> fields(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID connectorId,
                                             @Valid @RequestBody OrderSystems.FieldMap req) {
        return ApiResponse.ok(orders.saveFields(me, orgId, connectorId, req));
    }
}
