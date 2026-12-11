package com.exiwave.verification;

import com.exiwave.common.api.ApiResponse;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

/** Read-only for every signed-in user: which accounts get the blue badge. There is no write endpoint here. */
@RestController
@RequestMapping("/api/v1/verified-accounts")
@Tag(name = "Verified accounts")
public class VerificationController {
    private final AccountVerificationService verification;

    public VerificationController(AccountVerificationService verification) { this.verification = verification; }

    @GetMapping
    @Operation(summary = "Ids of currently verified accounts (blue badge); `version` changes whenever any badge is granted or revoked")
    public ApiResponse<Map<String, Object>> list() {
        AccountVerificationService.Snapshot s = verification.verifiedIds();
        return ApiResponse.ok(Map.of("ids", s.ids(), "version", s.version().toString()));
    }
}
