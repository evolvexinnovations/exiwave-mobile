package com.exiwave.games.room;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.games.room.dto.RoomDtos.*;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/games")
@Tag(name = "Games")
public class RoomController {
    private final RoomService rooms;

    public RoomController(RoomService rooms) { this.rooms = rooms; }

    @PostMapping("/rooms") public ApiResponse<RoomView> create(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody CreateRoom req) { return ApiResponse.ok(rooms.create(me, req)); }
    @PostMapping("/rooms/solo") public ApiResponse<RoomView> solo(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody SoloRequest req) { return ApiResponse.ok(rooms.solo(me, req)); }
    @GetMapping("/rooms") public ApiResponse<List<RoomSummary>> list(@AuthenticationPrincipal AuthenticatedUser me, @RequestParam(defaultValue = "active") String state, @RequestParam(defaultValue = "0") int page) { return ApiResponse.ok(rooms.list(me, state, page)); }
    @GetMapping("/rooms/{id}") public ApiResponse<RoomView> get(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) { return ApiResponse.ok(rooms.get(me, id)); }
    @PostMapping("/rooms/{id}/invite") public ApiResponse<RoomView> invite(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id, @Valid @RequestBody InviteRequest req) { return ApiResponse.ok(rooms.invite(me, id, req)); }
    @PostMapping("/rooms/{id}/join") public ApiResponse<RoomView> join(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) { return ApiResponse.ok(rooms.join(me, id)); }
    @PostMapping("/rooms/{id}/decline") public ApiResponse<RoomView> decline(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) { return ApiResponse.ok(rooms.decline(me, id)); }
    @PostMapping("/rooms/{id}/leave") public ApiResponse<RoomView> leave(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) { return ApiResponse.ok(rooms.leave(me, id)); }
    @PostMapping("/rooms/{id}/ready") public ApiResponse<RoomView> ready(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id, @Valid @RequestBody ReadyRequest req) { return ApiResponse.ok(rooms.ready(me, id, req.ready())); }
    /** Ludo lobby: pick a free colour (seat 0 red, 1 green, 2 yellow, 3 blue); 409 when someone else has it. */
    @PostMapping("/rooms/{id}/color") public ApiResponse<RoomView> color(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id, @Valid @RequestBody ColorRequest req) { return ApiResponse.ok(rooms.color(me, id, req.seat())); }
    @PostMapping("/rooms/{id}/start") public ApiResponse<RoomView> start(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) { return ApiResponse.ok(rooms.start(me, id)); }
    @PostMapping("/rooms/{id}/action") public ApiResponse<RoomView> action(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id, @Valid @RequestBody ActionRequest req) { return ApiResponse.ok(rooms.action(me, id, req)); }
    @PostMapping("/rooms/{id}/rematch") public ApiResponse<RoomView> rematch(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) { return ApiResponse.ok(rooms.rematch(me, id)); }

    /** Public matchmaking is retired: both answer 410 so older clients get a clear message. */
    @PostMapping("/queue") public ApiResponse<Void> queue(@RequestBody(required = false) QueueRequest ignored) { throw RoomService.matchmakingRetired(); }
    @DeleteMapping("/queue") public ApiResponse<Void> dequeue() { throw RoomService.matchmakingRetired(); }

    @GetMapping("/rivalry/{userId}") public ApiResponse<RivalryView> rivalry(@PathVariable UUID userId) { return ApiResponse.ok(rooms.rivalry(userId)); }
    @GetMapping("/profile/{userId}") public ApiResponse<ProfileView> profile(@PathVariable UUID userId) { return ApiResponse.ok(rooms.profile(userId)); }
}
