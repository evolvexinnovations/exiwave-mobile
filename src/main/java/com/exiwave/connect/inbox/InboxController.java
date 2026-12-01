package com.exiwave.connect.inbox;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.api.PageResponse;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.connect.domain.ConnectEnums.ConversationStatus;
import com.exiwave.connect.inbox.InboxService.*;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/** G6 team inbox: views, assignment, departments, tags, private notes, SLA, escalation, availability, team workload. */
@RestController
@RequestMapping("/api/v1/connect/orgs/{orgId}/inbox")
@Tag(name = "ExiWave Connect — team inbox")
public class InboxController {
    private final InboxService inbox;

    public InboxController(InboxService inbox) { this.inbox = inbox; }

    @GetMapping
    public ApiResponse<PageResponse<InboxItem>> list(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId,
                                                     @RequestParam(defaultValue = "open") String view, @RequestParam(required = false) String q,
                                                     @RequestParam(required = false) UUID agentId, @RequestParam(required = false) UUID departmentId,
                                                     @RequestParam(required = false) UUID tagId, @RequestParam(required = false) ConversationStatus status,
                                                     @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) Instant from,
                                                     @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) Instant to,
                                                     @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "25") int size) {
        return ApiResponse.ok(inbox.list(me, orgId, new Filter(view, q, agentId, departmentId, tagId, status, from, to), page, size));
    }

    @GetMapping("/counts")
    public ApiResponse<Map<String, Long>> counts(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId) { return ApiResponse.ok(inbox.counts(me, orgId)); }

    @GetMapping("/conversations/{id}")
    public ApiResponse<Detail> detail(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id) {
        return ApiResponse.ok(inbox.detail(me, orgId, id));
    }

    @PostMapping("/conversations/{id}/assign")
    public ApiResponse<Detail> assign(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id, @RequestBody(required = false) AssignRequest req) {
        return ApiResponse.ok(inbox.assign(me, orgId, id, req));
    }

    @PostMapping("/conversations/{id}/department")
    public ApiResponse<Detail> department(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id, @RequestBody(required = false) DepartmentRequest req) {
        return ApiResponse.ok(inbox.department(me, orgId, id, req));
    }

    @PostMapping("/conversations/{id}/priority")
    public ApiResponse<Detail> priority(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id, @RequestBody PriorityRequest req) {
        return ApiResponse.ok(inbox.priority(me, orgId, id, req));
    }

    @PutMapping("/conversations/{id}/tags")
    public ApiResponse<Detail> tags(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id, @RequestBody TagsRequest req) {
        return ApiResponse.ok(inbox.tags(me, orgId, id, req));
    }

    @PostMapping("/conversations/{id}/notes")
    public ApiResponse<Detail> note(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id, @RequestBody NoteRequest req) {
        return ApiResponse.ok(inbox.note(me, orgId, id, req));
    }

    @PostMapping("/conversations/{id}/escalate")
    public ApiResponse<Detail> escalate(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id, @RequestBody EscalateRequest req) {
        return ApiResponse.ok(inbox.escalate(me, orgId, id, req));
    }

    @DeleteMapping("/conversations/{id}/escalate")
    public ApiResponse<Detail> deescalate(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id) {
        return ApiResponse.ok(inbox.deescalate(me, orgId, id));
    }

    @GetMapping("/me/status")
    public ApiResponse<Map<String, String>> myStatus(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId) {
        return ApiResponse.ok(Map.of("status", inbox.myStatus(me, orgId)));
    }

    @PutMapping("/me/status")
    public ApiResponse<Map<String, String>> setStatus(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @RequestBody StatusRequest req) {
        return ApiResponse.ok(Map.of("status", inbox.setStatus(me, orgId, req)));
    }

    @GetMapping("/team")
    public ApiResponse<Team> team(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId) { return ApiResponse.ok(inbox.team(me, orgId)); }

    @GetMapping("/departments")
    public ApiResponse<List<DepartmentView>> departments(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId) { return ApiResponse.ok(inbox.departments(me, orgId)); }

    @PostMapping("/departments/defaults")
    public ApiResponse<List<DepartmentView>> seed(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId) { return ApiResponse.ok(inbox.seedDepartments(me, orgId)); }

    @PostMapping("/departments")
    public ApiResponse<List<DepartmentView>> createDepartment(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @RequestBody DepartmentSave req) {
        return ApiResponse.ok(inbox.saveDepartment(me, orgId, null, req));
    }

    @PutMapping("/departments/{id}")
    public ApiResponse<List<DepartmentView>> updateDepartment(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id, @RequestBody DepartmentSave req) {
        return ApiResponse.ok(inbox.saveDepartment(me, orgId, id, req));
    }

    @DeleteMapping("/departments/{id}")
    public ApiResponse<List<DepartmentView>> deleteDepartment(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id) {
        return ApiResponse.ok(inbox.deleteDepartment(me, orgId, id));
    }

    @GetMapping("/tags")
    public ApiResponse<List<TagView>> tags(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId) { return ApiResponse.ok(inbox.tagList(me, orgId)); }

    @PostMapping("/tags")
    public ApiResponse<List<TagView>> createTag(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @RequestBody TagSave req) {
        return ApiResponse.ok(inbox.saveTag(me, orgId, null, req));
    }

    @PutMapping("/tags/{id}")
    public ApiResponse<List<TagView>> updateTag(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id, @RequestBody TagSave req) {
        return ApiResponse.ok(inbox.saveTag(me, orgId, id, req));
    }

    @DeleteMapping("/tags/{id}")
    public ApiResponse<List<TagView>> deleteTag(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id) {
        return ApiResponse.ok(inbox.deleteTag(me, orgId, id));
    }

    @GetMapping("/settings")
    public ApiResponse<Settings> settings(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId) { return ApiResponse.ok(inbox.settings(me, orgId)); }

    @PutMapping("/settings")
    public ApiResponse<Settings> saveSettings(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @RequestBody Settings req) {
        return ApiResponse.ok(inbox.saveSettings(me, orgId, req));
    }
}
