package com.exiwave.games;

import com.exiwave.common.api.ApiResponse;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.games.dto.GameDtos.*;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/games")
@Tag(name = "Games")
public class GameController {
    private final GameService games;

    public GameController(GameService games) { this.games = games; }

    @PostMapping("/challenges") public ApiResponse<ChallengeView> create(@AuthenticationPrincipal AuthenticatedUser me, @Valid @RequestBody CreateChallenge req) { return ApiResponse.ok(games.create(me, req)); }
    @GetMapping("/challenges") public ApiResponse<List<ChallengeView>> mine(@AuthenticationPrincipal AuthenticatedUser me) { return ApiResponse.ok(games.mine(me)); }
    @GetMapping("/challenges/{id}") public ApiResponse<ChallengeView> get(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) { return ApiResponse.ok(games.get(me, id)); }
    @PostMapping("/challenges/{id}/accept") public ApiResponse<ChallengeView> accept(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) { return ApiResponse.ok(games.accept(me, id)); }
    @PostMapping("/challenges/{id}/decline") public ApiResponse<ChallengeView> decline(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id) { return ApiResponse.ok(games.decline(me, id)); }
    @PostMapping("/challenges/{id}/move") public ApiResponse<ChallengeView> move(@AuthenticationPrincipal AuthenticatedUser me, @PathVariable UUID id, @Valid @RequestBody MoveRequest req) { return ApiResponse.ok(games.move(me, id, req)); }

    @GetMapping("/ratings/me") public ApiResponse<List<RatingView>> myRatings(@AuthenticationPrincipal AuthenticatedUser me) { return ApiResponse.ok(games.ratingsOf(me.userId())); }
    @GetMapping("/ratings/{userId}") public ApiResponse<List<RatingView>> ratings(@PathVariable UUID userId) { return ApiResponse.ok(games.ratingsOf(userId)); }
    @GetMapping("/leaderboard") public ApiResponse<Leaderboard> leaderboard(@AuthenticationPrincipal AuthenticatedUser me, @RequestParam(required = false) String game) { return ApiResponse.ok(games.leaderboard(me, game)); }
}
