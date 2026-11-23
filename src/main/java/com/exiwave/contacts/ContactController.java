package com.exiwave.contacts;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.api.PageResponse;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.contacts.dto.ContactDtos.*;
import com.exiwave.identity.UserService;
import com.exiwave.identity.dto.UserDtos;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.UUID;

@RestController
@RequestMapping("/api/v1/contacts")
@Tag(name = "Contacts")
public class ContactController {
    private final ContactService contacts;
    private final UserService users;
    private final CommonGroupsService commonGroups;

    public ContactController(ContactService contacts, UserService users, CommonGroupsService commonGroups) {
        this.contacts = contacts;
        this.users = users;
        this.commonGroups = commonGroups;
    }

    @PostMapping("/discover")
    public ApiResponse<DiscoverResponse> discover(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody DiscoverRequest req) {
        return ApiResponse.ok(contacts.discover(me, req));
    }

    @GetMapping
    public ApiResponse<PageResponse<ContactView>> list(@AuthenticationPrincipal AuthenticatedUser me,
                                                       @RequestParam(defaultValue = "0") int page,
                                                       @RequestParam(defaultValue = "50") int size) {
        return ApiResponse.ok(contacts.list(me, page, size));
    }

    @PostMapping
    public ApiResponse<ContactView> add(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody AddContactRequest req) {
        return ApiResponse.ok(contacts.add(me, req));
    }

    @DeleteMapping("/{userId}")
    public ApiResponse<Void> remove(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID userId) {
        contacts.remove(me, userId);
        return ApiResponse.ok();
    }

    @GetMapping("/profile/{userId}")
    public ApiResponse<UserDtos.PublicProfile> profile(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID userId) {
        return ApiResponse.ok(users.publicProfile(userId, me == null ? null : me.userId()));
    }

    /** Groups you and this person are both in (unknown-sender card: "Evolve X Innovations" / "No common groups"). */
    @GetMapping("/{userId}/common-groups")
    public ApiResponse<java.util.Map<String, java.util.List<CommonGroupsService.CommonGroup>>> commonGroups(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID userId) {
        return ApiResponse.ok(java.util.Map.of("groups", commonGroups.between(me.userId(), userId)));
    }

    @GetMapping("/blocks")
    public ApiResponse<PageResponse<BlockView>> blocks(@AuthenticationPrincipal AuthenticatedUser me,
                                                       @RequestParam(defaultValue = "0") int page,
                                                       @RequestParam(defaultValue = "50") int size) {
        return ApiResponse.ok(contacts.listBlocks(me, page, size));
    }

    @PutMapping("/blocks/{userId}")
    public ApiResponse<Void> block(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID userId) {
        contacts.block(me, userId);
        return ApiResponse.ok();
    }

    @DeleteMapping("/blocks/{userId}")
    public ApiResponse<Void> unblock(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID userId) {
        contacts.unblock(me, userId);
        return ApiResponse.ok();
    }
}
