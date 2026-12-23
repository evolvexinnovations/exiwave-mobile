package com.exiwave.connect.ai;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.connect.ai.WorkflowGenerator.ComposeRequest;
import com.exiwave.connect.ai.WorkflowGenerator.GenerateRequest;
import com.exiwave.connect.ai.WorkflowGenerator.GenerateResult;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.Map;
import java.util.UUID;

@RestController
@Tag(name = "ExiWave Connect — AI workflow generator")
public class WorkflowGeneratorController {
    private final WorkflowGenerator generator;
    private final ChatReviewer reviewer;

    public WorkflowGeneratorController(WorkflowGenerator generator, ChatReviewer reviewer) { this.generator = generator; this.reviewer = reviewer; }

    @PostMapping("/api/v1/connect/orgs/{orgId}/workflows/{id}/review")
    @Operation(summary = "Review my chat: follows every path a customer can take and lists what loses customers, with how to fix it (nothing is changed)")
    public ApiResponse<ChatReviewer.Review> review(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id) {
        return ApiResponse.ok(reviewer.review(me, orgId, id));
    }

    @GetMapping("/api/v1/connect/workflow-generator")
    @Operation(summary = "Whether Exi's AI drafts workflows (otherwise a rules-based draft is made)")
    public ApiResponse<Map<String, Object>> info() { return ApiResponse.ok(Map.of("ai", generator.aiAvailable())); }

    @PostMapping("/api/v1/connect/orgs/{orgId}/workflows/generate")
    @Operation(summary = "Draft a chat workflow from a description (not saved; create it to edit and publish)")
    public ApiResponse<GenerateResult> generate(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @Valid @RequestBody GenerateRequest req) {
        return ApiResponse.ok(generator.generate(me, orgId, req));
    }

    @PostMapping("/api/v1/connect/orgs/{orgId}/workflows/plan")
    @Operation(summary = "Exi reads what the owner wants, in their words, and suggests the menu buttons (nothing is saved)")
    public ApiResponse<WorkflowGenerator.PlanResult> plan(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @Valid @RequestBody WorkflowGenerator.GenerateRequest req) {
        return ApiResponse.ok(generator.plan(me, orgId, req));
    }

    @PostMapping("/api/v1/connect/orgs/{orgId}/workflows/compose")
    @Operation(summary = "Guided setup: build a chat workflow draft from a welcome, menu options and what each option does (not saved)")
    public ApiResponse<GenerateResult> compose(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @Valid @RequestBody ComposeRequest req) {
        return ApiResponse.ok(generator.compose(me, orgId, req));
    }

    @PostMapping("/api/v1/connect/orgs/{orgId}/workflows/recipe")
    @Operation(summary = "Guided setup: a keyword reply or a reminder at a fixed time, as a workflow draft (not saved)")
    public ApiResponse<GenerateResult> recipe(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @Valid @RequestBody WorkflowGenerator.RecipeRequest req) {
        return ApiResponse.ok(generator.recipe(me, orgId, req));
    }
}
