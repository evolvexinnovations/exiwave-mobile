package com.exiwave.games.room;

import com.exiwave.games.GameType;
import com.exiwave.games.room.engine.BotDifficulty;
import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

/** A multiplayer match: lobby → playing → finished (or abandoned). The engine state is server-only. */
@Entity
@Table(name = "game_room")
public class GameRoom {
    @Id private UUID id;
    @Enumerated(EnumType.STRING) @Column(nullable = false, length = 16) private GameType game;
    @Enumerated(EnumType.STRING) @Column(nullable = false, length = 16) private RoomMode mode;
    @Enumerated(EnumType.STRING) @Column(nullable = false, length = 16) private RoomVisibility visibility;
    @Column(name = "host_id", nullable = false) private UUID hostId;
    @Column(name = "max_players", nullable = false) private int maxPlayers;
    @Column(name = "min_players", nullable = false) private int minPlayers;
    @Enumerated(EnumType.STRING) @Column(nullable = false, length = 16) private RoomState state;
    @Column(name = "state_json", columnDefinition = "text") private String stateJson;
    @Column(name = "rematch_of") private UUID rematchOf;
    /** Bot strength; null for a human-only room. */
    @Enumerated(EnumType.STRING) @Column(length = 8) private BotDifficulty difficulty;
    /** Fill every empty seat with a bot when the host starts. */
    @Column(name = "fill_with_bots", nullable = false) private boolean fillWithBots;
    @Column(name = "created_at", nullable = false) private Instant createdAt;
    @Column(name = "started_at") private Instant startedAt;
    @Column(name = "finished_at") private Instant finishedAt;
    @Column(name = "expires_at") private Instant expiresAt;
    @Version private long version;

    protected GameRoom() {}

    public GameRoom(GameType game, RoomMode mode, RoomVisibility visibility, UUID hostId, int minPlayers, int maxPlayers, UUID rematchOf, Instant now, Instant expiresAt) {
        this.id = UUID.randomUUID();
        this.game = game;
        this.mode = mode;
        this.visibility = visibility;
        this.hostId = hostId;
        this.minPlayers = minPlayers;
        this.maxPlayers = maxPlayers;
        this.rematchOf = rematchOf;
        this.state = RoomState.LOBBY;
        this.createdAt = now;
        this.expiresAt = expiresAt;
    }

    public UUID getId() { return id; }
    public GameType getGame() { return game; }
    public RoomMode getMode() { return mode; }
    public RoomVisibility getVisibility() { return visibility; }
    public UUID getHostId() { return hostId; }
    public int getMaxPlayers() { return maxPlayers; }
    public int getMinPlayers() { return minPlayers; }
    public RoomState getState() { return state; }
    public String getStateJson() { return stateJson; }
    public UUID getRematchOf() { return rematchOf; }
    public BotDifficulty getDifficulty() { return difficulty; }
    public boolean isFillWithBots() { return fillWithBots; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getStartedAt() { return startedAt; }
    public Instant getFinishedAt() { return finishedAt; }
    public Instant getExpiresAt() { return expiresAt; }
    public long getVersion() { return version; }

    public boolean isHost(UUID userId) { return hostId.equals(userId); }
    public void setBots(BotDifficulty difficulty, boolean fillWithBots) { this.difficulty = difficulty; this.fillWithBots = fillWithBots; }
    public boolean isLobbyExpired(Instant now) { return state == RoomState.LOBBY && expiresAt != null && !now.isBefore(expiresAt); }

    public void touch(Instant expiresAt) { this.expiresAt = expiresAt; }
    public void transferHost(UUID userId) { this.hostId = userId; }
    public void start(String stateJson, Instant now) { this.state = RoomState.PLAYING; this.stateJson = stateJson; this.startedAt = now; this.expiresAt = null; }
    public void updateState(String stateJson) { this.stateJson = stateJson; }
    public void finish(Instant now) {
        if (state != RoomState.PLAYING) throw com.exiwave.common.error.ApiException.invalidState("The match is not in progress.");
        this.state = RoomState.FINISHED; this.finishedAt = now;
    }
    public void abandon(Instant now) { this.state = RoomState.ABANDONED; this.finishedAt = now; }
}
