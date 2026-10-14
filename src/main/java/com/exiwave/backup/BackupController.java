package com.exiwave.backup;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.api.PageResponse;
import com.exiwave.common.security.AuthenticatedUser;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.UUID;

@RestController
@RequestMapping("/api/v1/backups")
@Tag(name = "Backups", description = "Manifests of client-encrypted backups (no content is stored)")
public class BackupController {
    private final BackupService backups;

    public BackupController(BackupService backups) {
        this.backups = backups;
    }

    @PostMapping("/manifests") public ApiResponse<BackupService.ManifestView> register(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody BackupService.RegisterManifest req) { return ApiResponse.ok(backups.register(me, req)); }
    @GetMapping("/manifests") public ApiResponse<PageResponse<BackupService.ManifestView>> list(@AuthenticationPrincipal AuthenticatedUser me, @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "20") int size) { return ApiResponse.ok(backups.list(me, page, size)); }
    @DeleteMapping("/manifests/{id}") public ApiResponse<Void> delete(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) { backups.delete(me, id); return ApiResponse.ok(); }
    @GetMapping("/restore-check") public ApiResponse<BackupService.RestoreCheck> check(@AuthenticationPrincipal AuthenticatedUser me, @RequestParam int formatVersion, @RequestParam String checksumSha256) { return ApiResponse.ok(backups.check(me, formatVersion, checksumSha256)); }
}
