package com.exiwave.payments;

import com.exiwave.common.api.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

@RestController
@RequestMapping("/api/v1/payments")
@Validated
@Tag(name = "Payments", description = "UPI QR validation for external-app handoff; no money moves through ExiWave")
public class PaymentController {
    private final UpiService upi;

    public PaymentController(UpiService upi) {
        this.upi = upi;
    }

    public record ParseRequest(@NotBlank @Size(max = 2048) String uri) {}

    @PostMapping("/upi/parse")
    public ApiResponse<UpiService.ParsedUpi> parse(@RequestBody ParseRequest req) {
        return ApiResponse.ok(upi.parse(req.uri()));
    }

    @GetMapping("/capabilities")
    public ApiResponse<Map<String, Object>> capabilities() {
        return ApiResponse.ok(Map.of(
                "upiHandoff", true,
                "nativePayments", false,
                "merchantPayments", Map.of("provider", "razorpay", "enabled", false, "note", "Requires account approval and server-side order/signature verification before enabling.")));
    }
}
