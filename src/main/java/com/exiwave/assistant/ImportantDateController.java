package com.exiwave.assistant;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.security.AuthenticatedUser;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/assistant/dates")
@Tag(name = "@exi", description = "Birthdays and important dates Exi remembers (backed by yearly reminders)")
public class ImportantDateController {
    private final ImportantDateService dates;

    public ImportantDateController(ImportantDateService dates) { this.dates = dates; }

    @GetMapping public ApiResponse<List<ImportantDateService.DateView>> list(@AuthenticationPrincipal AuthenticatedUser me) { return ApiResponse.ok(dates.list(me.userId())); }
    @PostMapping public ApiResponse<ImportantDateService.DateView> create(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody ImportantDateService.DateRequest req) { return ApiResponse.ok(dates.create(me.userId(), req)); }
    @PutMapping("/{id}") public ApiResponse<ImportantDateService.DateView> update(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id, @Valid @RequestBody ImportantDateService.DateRequest req) { return ApiResponse.ok(dates.update(me.userId(), id, req)); }
    @DeleteMapping("/{id}") public ApiResponse<Void> delete(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) { dates.delete(me.userId(), id); return ApiResponse.ok(); }
}
