package com.exiwave.games.room;

public enum RoomState {
    LOBBY, PLAYING, FINISHED, ABANDONED;

    public boolean isActive() { return this == LOBBY || this == PLAYING; }
}
