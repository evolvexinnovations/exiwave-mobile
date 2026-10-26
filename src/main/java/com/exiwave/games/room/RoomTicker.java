package com.exiwave.games.room;

import com.exiwave.games.GameType;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.util.List;
import java.util.UUID;

/**
 * Drives the engines' clocks: every second each PLAYING room gets {@code engine.tick} (Ludo turn
 * timeouts, Blitz round ends) and its computer players get to act when their move is due; the set of
 * active rooms lives in {@link RoomService} and is refilled from the database on startup. Also expires
 * idle lobbies and runs public matchmaking.
 */
@Component
public class RoomTicker {
    private static final Logger log = LoggerFactory.getLogger(RoomTicker.class);
    private final RoomService rooms;
    private final Clock clock;

    public RoomTicker(RoomService rooms, Clock clock) { this.rooms = rooms; this.clock = clock; }

    @EventListener(ApplicationReadyEvent.class)
    public void refill() {
        try { log.info("game rooms: {} playing room(s) resumed", rooms.loadActive().size()); }
        catch (RuntimeException e) { log.warn("game rooms: could not load active rooms: {}", e.getClass().getSimpleName()); }
    }

    @Scheduled(fixedDelay = 1000, initialDelay = 5000)
    public void tick() {
        for (UUID id : List.copyOf(rooms.activeRooms())) {
            try {
                if (!rooms.tick(id, clock.instant())) rooms.activeRooms().remove(id);
            } catch (RuntimeException e) {
                log.warn("game room {} tick failed: {}", id, e.toString());
            }
        }
    }

    @Scheduled(fixedDelayString = "PT30S", initialDelayString = "PT20S")
    public void expireLobbies() {
        try { rooms.expireLobbies(); }
        catch (RuntimeException e) { log.warn("game rooms: lobby expiry failed: {}", e.toString()); }
    }

    @Scheduled(fixedDelayString = "PT2S", initialDelayString = "PT10S")
    public void matchmake() {
        for (GameType g : GameType.values()) {
            if (!g.isRoomGame()) continue;
            try { for (int i = 0; i < 10 && rooms.matchmake(g).isPresent(); i++) { } }
            catch (RuntimeException e) { log.warn("game rooms: matchmaking {} failed: {}", g, e.toString()); }
        }
    }
}
