package com.exiwave.games.room;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

/** A seat in a room. {@code leftAt} set = the player walked out (lobby rows are deleted instead, so the seat frees up). {@code bot} = a computer player. */
@Entity
@Table(name = "game_room_player")
public class GameRoomPlayer {
    @EmbeddedId private RoomUserId id;
    @Column(nullable = false) private int seat;
    private Integer team;
    @Column(nullable = false) private boolean ready;
    @Column(nullable = false) private boolean connected = true;
    @Column(nullable = false) private boolean bot;
    @Column(name = "result_rank") private Integer resultRank;
    private Integer score;
    @Column(name = "rating_delta") private Integer ratingDelta;
    @Column(name = "last_nonce", length = 64) private String lastNonce;
    @Column(name = "joined_at", nullable = false) private Instant joinedAt;
    @Column(name = "left_at") private Instant leftAt;

    protected GameRoomPlayer() {}

    public GameRoomPlayer(UUID roomId, UUID userId, int seat, Integer team, boolean ready, Instant now) {
        this(roomId, userId, seat, team, ready, false, now);
    }

    public GameRoomPlayer(UUID roomId, UUID userId, int seat, Integer team, boolean ready, boolean bot, Instant now) {
        this.id = new RoomUserId(roomId, userId);
        this.seat = seat;
        this.team = team;
        this.ready = ready;
        this.bot = bot;
        this.joinedAt = now;
    }

    public RoomUserId getId() { return id; }
    public UUID getRoomId() { return id.getRoomId(); }
    public UUID getUserId() { return id.getUserId(); }
    public int getSeat() { return seat; }
    public Integer getTeam() { return team; }
    public boolean isReady() { return ready; }
    public boolean isConnected() { return connected; }
    public boolean isBot() { return bot; }
    public Integer getResultRank() { return resultRank; }
    public Integer getScore() { return score; }
    public Integer getRatingDelta() { return ratingDelta; }
    public String getLastNonce() { return lastNonce; }
    public Instant getJoinedAt() { return joinedAt; }
    public Instant getLeftAt() { return leftAt; }
    public boolean hasLeft() { return leftAt != null; }

    public void setReady(boolean ready) { this.ready = ready; }
    public void setConnected(boolean connected) { this.connected = connected; }
    public void leave(Instant now) { this.leftAt = now; this.connected = false; this.ready = false; }
    public void rejoin(int seat, Integer team, Instant now) { this.seat = seat; this.team = team; this.leftAt = null; this.connected = true; this.ready = false; this.joinedAt = now; }
    /** Lobby colour change (Ludo): the seat is the colour. */
    public void moveSeat(int seat, Integer team) { this.seat = seat; this.team = team; }
    public void setLastNonce(String nonce) { this.lastNonce = nonce; }
    public void result(int rank, int score, int ratingDelta) { this.resultRank = rank; this.score = score; this.ratingDelta = ratingDelta; }
}
