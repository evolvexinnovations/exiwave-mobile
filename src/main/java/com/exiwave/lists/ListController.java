package com.exiwave.lists;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.api.PageResponse;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.lists.ListDtos.*;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.UUID;

@RestController
@RequestMapping("/api/v1")
@Tag(name = "Lists & Reminders")
public class ListController {
    private final ShoppingListService lists;
    private final ReminderService reminders;

    public ListController(ShoppingListService lists, ReminderService reminders) {
        this.lists = lists;
        this.reminders = reminders;
    }

    @PostMapping("/lists") public ApiResponse<ListView> create(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody CreateList req) { return ApiResponse.ok(lists.create(me, req)); }
    @GetMapping("/lists") public ApiResponse<PageResponse<ListView>> mine(@AuthenticationPrincipal AuthenticatedUser me, @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "50") int size) { return ApiResponse.ok(lists.mine(me, page, size)); }
    @GetMapping("/lists/{id}") public ApiResponse<ListDetail> get(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) { return ApiResponse.ok(lists.get(me, id)); }
    @PatchMapping("/lists/{id}") public ApiResponse<ListView> rename(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id, @Valid @RequestBody RenameList req) { return ApiResponse.ok(lists.rename(me, id, req)); }
    @DeleteMapping("/lists/{id}") public ApiResponse<Void> delete(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) { lists.delete(me, id); return ApiResponse.ok(); }
    @PostMapping("/lists/{id}/items") public ApiResponse<ItemView> addItem(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id, @Valid @RequestBody AddItem req) { return ApiResponse.ok(lists.addItem(me, id, req)); }
    @PatchMapping("/lists/{id}/items/{itemId}") public ApiResponse<ItemView> updateItem(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id, @PathVariable UUID itemId, @Valid @RequestBody UpdateItem req) { return ApiResponse.ok(lists.updateItem(me, id, itemId, req)); }
    @DeleteMapping("/lists/{id}/items/{itemId}") public ApiResponse<Void> removeItem(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id, @PathVariable UUID itemId) { lists.removeItem(me, id, itemId); return ApiResponse.ok(); }
    @PutMapping("/lists/{id}/shares") public ApiResponse<ShareView> share(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id, @Valid @RequestBody ShareRequest req) { return ApiResponse.ok(lists.share(me, id, req)); }
    @DeleteMapping("/lists/{id}/shares/{userId}") public ApiResponse<Void> unshare(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id, @PathVariable UUID userId) { lists.unshare(me, id, userId); return ApiResponse.ok(); }

    @PostMapping("/reminders") public ApiResponse<ReminderView> createReminder(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody CreateReminder req) { return ApiResponse.ok(reminders.create(me, req)); }
    @GetMapping("/reminders") public ApiResponse<PageResponse<ReminderView>> listReminders(@AuthenticationPrincipal AuthenticatedUser me, @RequestParam(required = false) String state, @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "100") int size) { return ApiResponse.ok(reminders.list(me, state, page, size)); }
    @PatchMapping("/reminders/{id}") public ApiResponse<ReminderView> updateReminder(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id, @Valid @RequestBody UpdateReminder req) { return ApiResponse.ok(reminders.update(me, id, req)); }
    @DeleteMapping("/reminders/{id}") public ApiResponse<Void> cancelReminder(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) { reminders.cancel(me, id); return ApiResponse.ok(); }
}
