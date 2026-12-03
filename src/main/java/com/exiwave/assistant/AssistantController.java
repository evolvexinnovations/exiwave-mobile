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
    private final AssistantTextService text;

    public AssistantController(AssistantService assistant, AssistantTextService text) {
        this.assistant = assistant;
        this.text = text;
    }

    @PostMapping("/ask")
    public ApiResponse<AssistantService.Result> ask(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody AssistantService.Request req) {
        return ApiResponse.ok(assistant.handle(me, req));
    }

    @PostMapping("/translate")
    public ApiResponse<AssistantTextService.TranslateResult> translate(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody AssistantTextService.TranslateRequest req) {
        return ApiResponse.ok(text.translate(me, req));
    }

    @PostMapping("/rewrite")
    public ApiResponse<AssistantTextService.RewriteResult> rewrite(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody AssistantTextService.RewriteRequest req) {
        return ApiResponse.ok(text.rewrite(me, req));
    }

    @PostMapping("/summarize")
    public ApiResponse<AssistantTextService.SummarizeResult> summarize(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody AssistantTextService.SummarizeRequest req) {
        return ApiResponse.ok(text.summarize(me, req));
    }

    /** Exi health (any signed-in user; no secrets). {@code diagnostics} is for developer screens only — never surface the model name as Exi's identity. */
    @GetMapping("/status")
    public ApiResponse<AssistantService.StatusView> status() {
        return ApiResponse.ok(assistant.status());
    }

    /** What Exi can do here, and which of it the user has switched on (drives Settings and [Enable …] prompts). */
    @GetMapping("/capabilities")
    public ApiResponse<java.util.List<CapabilityRegistry.Capability>> capabilities(@AuthenticationPrincipal AuthenticatedUser me) {
        return ApiResponse.ok(assistant.capabilities(me));
    }

    /** Exi image allowance for this account (e.g. 7 of 10 left). */
    @GetMapping("/images/quota")
    public ApiResponse<com.exiwave.assistant.images.ExiImages.Quota> imageQuota(@AuthenticationPrincipal AuthenticatedUser me) {
        return ApiResponse.ok(assistant.imageQuota(me));
    }

    /** Today's Exi allowances: pictures and questions left. */
    @GetMapping("/allowances")
    public ApiResponse<AssistantService.Allowances> allowances(@AuthenticationPrincipal AuthenticatedUser me) {
        return ApiResponse.ok(assistant.allowances(me));
    }

    @PostMapping("/confirm/{confirmationId}")
    public ApiResponse<AssistantService.Result> confirm(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID confirmationId) {
        return ApiResponse.ok(assistant.confirm(me, confirmationId));
    }
}
