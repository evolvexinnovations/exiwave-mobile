package com.exiwave.games.room.dto;

import com.exiwave.games.dto.GameDtos.RatingView;
import jakarta.validation.constraints.*;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

public final class RoomDtos {
    private RoomDtos() {}

    public record CreateRoom(@NotBlank @Pattern(regexp = "(?i)LUDO|BLITZ") String game, String mode, String visibility,
                             @Min(2) @Max(6) Integer maxPlayers, @Size(max = 6) List<UUID> invitees) {}
    public record InviteRequest(@NotEmpty @Size(max = 6) List<UUID> userIds) {}
    public record ReadyRequest(boolean ready) {}
    /** Engine action as a JSON object string; may carry a "nonce" so a retried request is not applied twice. */
    public record ActionRequest(@NotBlank @Size(max = 4000) String payload) {}
    public record QueueRequest(@NotBlank @Pattern(regexp = "(?i)LUDO|BLITZ") String game) {}
    public record QueueStatus(boolean queued, UUID roomId) {}

    public record RoomPlayerView(UUID userId, int seat, Integer team, boolean ready, boolean connected, Integer resultRank, Integer score, Integer ratingDelta, boolean left) {}
    public record RoomInviteView(UUID userId, String state) {}
    public record RoomResult(List<UUID> ranking, UUID winnerId, Map<UUID, Integer> scores, Map<UUID, Integer> ratingDeltas) {}

    public record RoomView(UUID id, String game, String mode, String visibility, UUID hostId, String state, int maxPlayers, int minPlayers,
                           Instant createdAt, Instant startedAt, Instant finishedAt, UUID rematchOf,
                           List<RoomPlayerView> players, List<RoomInviteView> invites,
                           Integer mySeat, boolean myTurn, boolean canStart,
                           /** Engine view for the caller's seat; null in LOBBY. */ Object match,
                           RoomResult result) {}

    /** Payload of every {@code game.room} realtime frame. */
    public record RoomFrame(UUID roomId, String event, RoomView view) {}

    public record RoomSummary(UUID id, String game, String mode, String visibility, UUID hostId, String state, int playerCount, int maxPlayers,
                              Instant createdAt, Instant startedAt, Instant finishedAt, List<UUID> players,
                              Integer myRank, Integer myScore, Integer myRatingDelta) {}

    public record RecentResult(UUID roomId, UUID challengeId, String game, String outcome, Instant finishedAt) {}
    public record RivalryView(UUID userId, int wins, int losses, int draws, String mostPlayedGame, List<RecentResult> recent) {}
    public record ProfileView(UUID userId, String displayName, Instant avatarUpdatedAt, int played, int wins, int losses, double winRate, String tier,
                              List<RatingView> ratings, List<RecentResult> recent) {}
}
