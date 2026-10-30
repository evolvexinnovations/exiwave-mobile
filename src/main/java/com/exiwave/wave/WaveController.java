package com.exiwave.wave;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.crypto.Hashing;
import com.exiwave.common.security.AuthenticatedUser;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/wave")
@Tag(name = "Wave (nearby share)")
public class WaveController {
    public record StartRequest(@Size(max = 255) String fileName, @Min(1) long size, Boolean transfer) {}
    public record JoinRequest(@NotBlank @Pattern(regexp = "\\d{6}") String code) {}

    private final WaveService wave;
    public WaveController(WaveService wave) { this.wave = wave; }

    @PostMapping
    public ApiResponse<WaveService.StartResult> start(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody StartRequest req) {
        return ApiResponse.ok(wave.start(me, req.fileName(), req.size(), Boolean.TRUE.equals(req.transfer())));
    }

    @PostMapping("/join")
    public ApiResponse<WaveService.JoinResult> join(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody JoinRequest req, HttpServletRequest http) {
        String ip = http.getHeader("X-Forwarded-For") != null ? http.getHeader("X-Forwarded-For").split(",")[0].trim() : http.getRemoteAddr();
        return ApiResponse.ok(wave.join(me, req.code(), Hashing.sha256Hex(ip)));
    }

    @DeleteMapping("/{code}")
    public ApiResponse<Void> end(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable String code) {
        wave.end(me, code);
        return ApiResponse.ok(null);
    }
}
