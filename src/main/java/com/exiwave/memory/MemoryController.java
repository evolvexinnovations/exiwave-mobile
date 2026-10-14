package com.exiwave.memory;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.api.PageResponse;
import com.exiwave.common.security.AuthenticatedUser;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/memory")
@Tag(name = "Memory", description = "Optional, opt-in personal memory for @exi")
public class MemoryController {
    private final MemoryService memory;

    public MemoryController(MemoryService memory) {
        this.memory = memory;
    }

    @GetMapping("/setting") public ApiResponse<MemoryService.SettingView> setting(@AuthenticationPrincipal AuthenticatedUser me) { return ApiResponse.ok(memory.setting(me)); }
    @PutMapping("/setting") public ApiResponse<MemoryService.SettingView> set(@AuthenticationPrincipal AuthenticatedUser me, @RequestBody Map<String, Boolean> body) { return ApiResponse.ok(memory.setEnabled(me, Boolean.TRUE.equals(body.get("enabled")))); }
    @GetMapping("/entries") public ApiResponse<PageResponse<MemoryService.EntryView>> list(@AuthenticationPrincipal AuthenticatedUser me, @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "50") int size) { return ApiResponse.ok(memory.list(me, page, size)); }
    @PostMapping("/entries") public ApiResponse<MemoryService.EntryView> add(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody MemoryService.EntryRequest req) { return ApiResponse.ok(memory.add(me, req.content(), "USER", null)); }
    @PatchMapping("/entries/{id}") public ApiResponse<MemoryService.EntryView> correct(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id, @Valid @RequestBody MemoryService.EntryRequest req) { return ApiResponse.ok(memory.correct(me, id, req)); }
    @DeleteMapping("/entries/{id}") public ApiResponse<Void> delete(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) { memory.delete(me, id); return ApiResponse.ok(); }
}
