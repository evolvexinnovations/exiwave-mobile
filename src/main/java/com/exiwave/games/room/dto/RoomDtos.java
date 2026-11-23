package com.exiwave.games.room.dto;

import com.exiwave.games.dto.GameDtos.RatingView;
import jakarta.validation.constraints.*;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

public final class RoomDtos {
    private RoomDtos() {}

    /** {@code game}: LUDO | CHESS | SUDOKU (retired names are refused by the service with "This game has been retired."). {@code visibility} is ignored: rooms are PRIVATE. */
    public record CreateRoom(@NotBlank @Pattern(regexp = "(?i)[A-Z_]{2,16}") String game, String mode, String visibility,
                             @Min(2) @Max(6) Integer maxPlayers, @Size(max = 6) List<UUID> invitees,
                             /** Computer players seated at once (highest seats). */ @Min(0) @Max(3) Integer bots,
                             /** EASY | NORMAL | HARD; default NORMAL when bots are involved. */ String difficulty,
                             /** Fill the empty seats with bots when the host starts. */ Boolean fillWithBots) {
        public CreateRoom(String game, String mode, String visibility, Integer maxPlayers, List<UUID> invitees) {
            this(game, mode, visibility, maxPlayers, invitees, null, null, null);
        }
    }
    /** A match that starts at once: me on seat 0 plus {@code bots} computer players (Sudoku: 0 = solo puzzle; Chess: always 1). */
    public record SoloRequest(@NotBlank @Pattern(regexp = "(?i)[A-Z_]{2,16}") String game, String mode, @Min(0) @Max(3) Integer bots, String difficulty) {}
    public record InviteRequest(@NotEmpty @Size(max = 6) List<UUID> userIds) {}
    public record ReadyRequest(boolean ready) {}
    /** Ludo colour = seat: 0 red, 1 green, 2 yellow, 3 blue. */
    public record ColorRequest(@Min(0) @Max(3) int seat) {}
    /** Engine action as a JSON object string; may carry a "nonce" so a retried request is not applied twice. */
    public record ActionRequest(@NotBlank @Size(max = 4000) String payload) {}
    /** Body of the retired {@code POST /queue}; kept so the endpoint can answer 410 instead of 400. */
    public record QueueRequest(String game) {}

    /** {@code bot} marks a computer player; {@code displayName} is set for bots only (humans resolve via profiles). */
    public record RoomPlayerView(UUID userId, int seat, Integer team, boolean ready, boolean connected, Integer resultRank, Integer score, Integer ratingDelta, boolean left,
                                 boolean bot, String displayName) {}
    public record RoomInviteView(UUID userId, String state) {}
    public record RoomResult(List<UUID> ranking, UUID winnerId, Map<UUID, Integer> scores, Map<UUID, Integer> ratingDeltas) {}

    public record RoomView(UUID id, String game, String mode, String visibility, UUID hostId, String state, int maxPlayers, int minPlayers,
                           Instant createdAt, Instant startedAt, Instant finishedAt, UUID rematchOf,
                           List<RoomPlayerView> players, List<RoomInviteView> invites,
                           Integer mySeat, boolean myTurn, boolean canStart,
                           /** Engine view for the caller's seat; null in LOBBY. */ Object match,
                           RoomResult result,
                           /** Bot strength (EASY|NORMAL|HARD), null for a human-only room; for Sudoku always the puzzle difficulty. */ String difficulty,
                           /** True when a bot is at the table or the room has a single seat: no rating or leaderboard effect. */ boolean casual) {}

    /** Payload of every {@code game.room} realtime frame. */
    public record RoomFrame(UUID roomId, String event, RoomView view) {}

    public record RoomSummary(UUID id, String game, String mode, String visibility, UUID hostId, String state, int playerCount, int maxPlayers,
                              Instant createdAt, Instant startedAt, Instant finishedAt, List<UUID> players,
                              Integer myRank, Integer myScore, Integer myRatingDelta, boolean casual, String difficulty) {}

    public record RecentResult(UUID roomId, UUID challengeId, String game, String outcome, Instant finishedAt, boolean vsComputer) {}
    public record RivalryView(UUID userId, int wins, int losses, int draws, String mostPlayedGame, List<RecentResult> recent) {}
    public record ProfileView(UUID userId, String displayName, Instant avatarUpdatedAt, int played, int wins, int losses, double winRate, String tier,
                              List<RatingView> ratings, List<RecentResult> recent) {}
}
