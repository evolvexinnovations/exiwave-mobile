package com.exiwave.games.room;

import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "game_room_invite")
public class GameRoomInvite {
    @EmbeddedId private RoomUserId id;
    @Enumerated(EnumType.STRING) @Column(nullable = false, length = 16) private InviteState state;
    @Column(name = "created_at", nullable = false) private Instant createdAt;

    protected GameRoomInvite() {}
    public GameRoomInvite(UUID roomId, UUID userId, Instant now) { this.id = new RoomUserId(roomId, userId); this.state = InviteState.PENDING; this.createdAt = now; }

    public RoomUserId getId() { return id; }
    public UUID getRoomId() { return id.getRoomId(); }
    public UUID getUserId() { return id.getUserId(); }
    public InviteState getState() { return state; }
    public Instant getCreatedAt() { return createdAt; }
    public boolean isPending() { return state == InviteState.PENDING; }
    public void setState(InviteState state) { this.state = state; }
}
