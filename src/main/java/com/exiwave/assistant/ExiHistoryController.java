package com.exiwave.assistant;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.memory.ConversationHistoryService;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.UUID;

/**
 * 12 Dec (owner): the Exi Assistant's "Clear this prompt" and "Clear chat". The conversation lives on the phone;
 * while Memory is on the server also keeps a copy of each turn (for "what did we discuss?"). Clearing on the phone
 * sends the exchange ids it removed, and exactly those turns are deleted here - nothing else.
 */
@RestController
@RequestMapping("/api/v1/assistant/history")
@Tag(name = "@exi")
public class ExiHistoryController {
    private final ConversationHistoryService conversations;

    public ExiHistoryController(ConversationHistoryService conversations) { this.conversations = conversations; }

    public record ForgetRequest(@NotNull @Size(min = 1, max = 100) List<UUID> exchangeIds) {}
    public record ForgetResult(int deleted) {}

    @PostMapping("/forget")
    public ApiResponse<ForgetResult> forget(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody ForgetRequest req) {
        return ApiResponse.ok(new ForgetResult(conversations.forget(me.userId(), req.exchangeIds())));
    }
}
