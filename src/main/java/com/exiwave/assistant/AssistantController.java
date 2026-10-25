package com.exiwave.assistant;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.security.AuthenticatedUser;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.UUID;

@RestController
@RequestMapping("/api/v1/assistant")
@Tag(name = "@exi", description = "Everyday assistant: natural-language calling, shopping lists, reminders, media handoff")
public class AssistantController {
    private final AssistantService assistant;

    public AssistantController(AssistantService assistant) {
        this.assistant = assistant;
    }

    @PostMapping("/ask")
    public ApiResponse<AssistantService.Result> ask(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody AssistantService.Request req) {
        return ApiResponse.ok(assistant.handle(me, req));
    }

    @PostMapping("/translate")
    public ApiResponse<AssistantService.TranslateResult> translate(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody AssistantService.TranslateRequest req) {
        return ApiResponse.ok(assistant.translate(me, req));
    }

    /** Exi diagnostics (any signed-in user; no secrets): provider on/off, model, last success / last error. */
    @org.springframework.web.bind.annotation.GetMapping("/status")
    public ApiResponse<com.exiwave.assistant.AssistantAnswerer.Status> status() {
        return ApiResponse.ok(assistant.status());
    }

    @PostMapping("/confirm/{confirmationId}")
    public ApiResponse<AssistantService.Result> confirm(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID confirmationId) {
        return ApiResponse.ok(assistant.confirm(me, confirmationId));
    }
}
