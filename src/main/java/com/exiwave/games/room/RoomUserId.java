package com.exiwave.games.room;

import jakarta.persistence.Column;
import jakarta.persistence.Embeddable;

import java.io.Serializable;
import java.util.Objects;
import java.util.UUID;

/** Composite key (room, user) shared by {@link GameRoomPlayer} and {@link GameRoomInvite}. */
@Embeddable
public class RoomUserId implements Serializable {
    @Column(name = "room_id", nullable = false) private UUID roomId;
    @Column(name = "user_id", nullable = false) private UUID userId;

    protected RoomUserId() {}
    public RoomUserId(UUID roomId, UUID userId) { this.roomId = roomId; this.userId = userId; }

    public UUID getRoomId() { return roomId; }
    public UUID getUserId() { return userId; }

    @Override public boolean equals(Object o) { return o instanceof RoomUserId k && Objects.equals(roomId, k.roomId) && Objects.equals(userId, k.userId); }
    @Override public int hashCode() { return Objects.hash(roomId, userId); }
}
