package com.exiwave.common.security;

import java.util.List;
import java.util.UUID;

/**
 * The computer players of the games rooms (seeded by {@code V17__game_bots.sql}). They are app_user
 * rows only so foreign keys hold; everywhere else they must look like nobody: not reachable for
 * messages, calls, contacts or challenges, never in discovery, leaderboards or public profiles.
 * {@code UserService.existsActive} is false for them, which is what every reachability check goes through.
 */
public final class BotUsers {
    public record Bot(UUID id, String displayName) {}

    public static final List<Bot> ALL = List.of(
            new Bot(UUID.fromString("00000000-0000-4000-8000-00000000b071"), "Exi Bot Nova"),
            new Bot(UUID.fromString("00000000-0000-4000-8000-00000000b072"), "Exi Bot Pixel"),
            new Bot(UUID.fromString("00000000-0000-4000-8000-00000000b073"), "Exi Bot Zed"));

    private BotUsers() {}

    public static boolean isBot(UUID userId) {
        if (userId == null) return false;
        for (Bot b : ALL) if (b.id().equals(userId)) return true;
        return false;
    }

    /** The bot's display name, or null for a human. */
    public static String nameOf(UUID userId) {
        for (Bot b : ALL) if (b.id().equals(userId)) return b.displayName();
        return null;
    }
}
