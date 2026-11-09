package com.exiwave.connect.web;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.api.PageResponse;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.connect.conversation.ConversationService;
import com.exiwave.connect.conversation.ConversationService.*;
import com.exiwave.connect.domain.ConnectEnums.ConversationStatus;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.UUID;

/** Milestone 3: live business chats in the console (list, handoff inbox, reply as the business, close). */
@RestController
@RequestMapping("/api/v1/connect/orgs/{orgId}/conversations")
@Tag(name = "ExiWave Connect — business chats")
public class ConversationController {
    private final ConversationService conversations;

    public ConversationController(ConversationService conversations) { this.conversations = conversations; }

    @GetMapping
    public ApiResponse<PageResponse<ConversationView>> list(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId,
                                                           @RequestParam(required = false) ConversationStatus status, @RequestParam(required = false) UUID businessAccountId,
                                                           @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "25") int size) {
        return ApiResponse.ok(conversations.list(me, orgId, status, businessAccountId, page, size));
    }

    @GetMapping("/counts")
    public ApiResponse<Counts> counts(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId) { return ApiResponse.ok(conversations.counts(me, orgId)); }

    @GetMapping("/{id}")
    public ApiResponse<ConversationDetail> get(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id) {
        return ApiResponse.ok(conversations.get(me, orgId, id));
    }

    @PostMapping("/{id}/reply")
    public ApiResponse<ConversationDetail> reply(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id, @Valid @RequestBody ReplyRequest req) {
        return ApiResponse.ok(conversations.reply(me, orgId, id, req));
    }

    @PostMapping("/{id}/products")
    public ApiResponse<ConversationDetail> sendProduct(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id,
                                                       @Valid @RequestBody SendProductRequest req) {
        return ApiResponse.ok(conversations.sendProduct(me, orgId, id, req));
    }

    /** A customer's photo; private (no caching), only for team members who can see the chat. */
    @GetMapping("/{id}/photos/{photoId}")
    public org.springframework.http.ResponseEntity<byte[]> photo(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id, @PathVariable UUID photoId) {
        PhotoData p = conversations.photo(me, orgId, id, photoId);
        return org.springframework.http.ResponseEntity.ok()
                .contentType(org.springframework.http.MediaType.parseMediaType(p.contentType()))
                .header("Cache-Control", "private, no-store")
                .header("X-Content-Type-Options", "nosniff")
                .body(p.data());
    }

    @PostMapping("/{id}/ask-to-end")
    public ApiResponse<ConversationDetail> askToEnd(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id) {
        return ApiResponse.ok(conversations.askToEnd(me, orgId, id));
    }

    @PostMapping("/{id}/close")
    public ApiResponse<ConversationDetail> close(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID orgId, @PathVariable UUID id,
                                                 @Valid @RequestBody(required = false) CloseRequest req) {
        return ApiResponse.ok(conversations.close(me, orgId, id, req));
    }
}
