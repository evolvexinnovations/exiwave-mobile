package com.exiwave.transfer;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.crypto.Hashing;
import com.exiwave.common.security.AuthenticatedUser;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

/**
 * Chat transfer between two phones of the same account.
 *
 * <ul>
 *   <li>{@code /api/v1/chat-transfer} — the API current apps use.</li>
 *   <li>{@code /api/v1/wave} — kept only so chat transfer keeps working from app builds released before TC-301
 *       (they send {@code transfer: true}). Anything else there is the discontinued Wave file sharing and gets
 *       410 Gone with a clear message.</li>
 * </ul>
 */
@RestController
@Tag(name = "Chat transfer")
public class ChatTransferController {
    public record StartRequest(@Min(1) long size) {}
    public record LegacyStartRequest(@Size(max = 255) String fileName, @Min(1) long size, Boolean transfer) {}
    public record JoinRequest(@NotBlank @Pattern(regexp = "\\d{6}") String code) {}

    private final ChatTransferService transfers;
    public ChatTransferController(ChatTransferService transfers) { this.transfers = transfers; }

    @PostMapping("/api/v1/chat-transfer")
    public ApiResponse<ChatTransferService.StartResult> start(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody StartRequest req) {
        return ApiResponse.ok(transfers.start(me, req.size()));
    }

    @PostMapping("/api/v1/chat-transfer/join")
    public ApiResponse<ChatTransferService.JoinResult> join(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody JoinRequest req, HttpServletRequest http) {
        return ApiResponse.ok(transfers.join(me, req.code(), ipHash(http)));
    }

    @DeleteMapping("/api/v1/chat-transfer/{code}")
    public ApiResponse<Void> end(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable String code) {
        transfers.end(me, code);
        return ApiResponse.ok(null);
    }

    // ---- legacy path (older app builds): chat transfer only; Wave file sharing is gone (TC-301)

    @PostMapping("/api/v1/wave")
    public ApiResponse<ChatTransferService.StartResult> legacyStart(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody LegacyStartRequest req) {
        if (!Boolean.TRUE.equals(req.transfer())) throw ChatTransferService.waveDiscontinued();
        return ApiResponse.ok(transfers.start(me, req.size()));
    }

    @PostMapping("/api/v1/wave/join")
    public ApiResponse<ChatTransferService.JoinResult> legacyJoin(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody JoinRequest req, HttpServletRequest http) {
        return ApiResponse.ok(transfers.join(me, req.code(), ipHash(http)));
    }

    @DeleteMapping("/api/v1/wave/{code}")
    public ApiResponse<Void> legacyEnd(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable String code) {
        transfers.end(me, code);
        return ApiResponse.ok(null);
    }

    private static String ipHash(HttpServletRequest http) {
        String xff = http.getHeader("X-Forwarded-For");
        return Hashing.sha256Hex(xff != null ? xff.split(",")[0].trim() : http.getRemoteAddr());
    }
}
