package com.exiwave.appadmin;

import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * App-wide on/off switches a super admin controls (Admin Console → ExiWave App → Feature switches). Each switch
 * is checked by the server at the one place that starts the thing (creating a game, a channel, a status…), so a
 * switch that's off really stops it, whichever app version people use. Everything defaults to ON, except
 * {@link #BUSINESSES} (13 Dec, owner: businesses aren't launched yet - hidden until a super admin turns them on).
 * Apps read the switches from GET /api/v1/app/features to hide what's off.
 */
@Service
public class FeatureSwitches {
    public record Def(String key, String label, String help, String group, boolean defaultOn) {
        public Def(String key, String label, String help, String group) { this(key, label, help, group, true); }
    }

    /** Business accounts in the app: finding them, search results, profiles and shops (not the business console). */
    public static final String BUSINESSES = "BUSINESSES";

    public static final List<Def> DEFS = List.of(
            new Def("GAMES", "Games", "All games: new challenges and game rooms. Matches already being played can finish.", "Games"),
            new Def("GAME_TICTACTOE", "Tic-tac-toe", "New Tic-tac-toe challenges.", "Games"),
            new Def("GAME_RPS", "Rock-paper-scissors", "New Rock-paper-scissors challenges.", "Games"),
            new Def("GAME_LUDO", "Ludo", "New Ludo rooms.", "Games"),
            new Def("GAME_CHESS", "Chess", "New Chess rooms.", "Games"),
            new Def("GAME_SUDOKU", "Sudoku", "New Sudoku rooms.", "Games"),
            new Def("GROUP_CREATE", "Creating groups", "People can create new groups. Existing groups keep working.", "Chats"),
            new Def("CALLS", "One-to-one calls", "Voice and video calls between two people.", "Chats"),
            new Def("CHANNEL_CREATE", "Creating channels", "People can create new channels.", "Channels & status"),
            new Def("CHANNEL_POST", "Channel posts", "Channel owners and admins can post.", "Channels & status"),
            new Def("STATUS_POST", "Status updates", "People can post status updates.", "Channels & status"),
            new Def(BUSINESSES, "Businesses in the app",
                    "Find businesses, businesses in the search bar, business profiles and shops. Off: hidden everywhere in the app and on ExiWave Web "
                            + "(chats people already have with a business keep working). The business console keeps working for setting businesses up.",
                    "Businesses", false));

    private static final Map<String, Def> BY_KEY = new LinkedHashMap<>();
    static { for (Def d : DEFS) BY_KEY.put(d.key(), d); }
    private static final Duration TTL = Duration.ofSeconds(20);

    private final JdbcTemplate jdbc;
    private final Clock clock;
    private final boolean businessesDefaultOn;
    private volatile Map<String, Row> cache = Map.of();
    private volatile Instant cachedAt = Instant.EPOCH;

    record Row(boolean enabled, String message, UUID updatedBy, Instant updatedAt) {}

    public FeatureSwitches(JdbcTemplate jdbc, Clock clock,
                           @org.springframework.beans.factory.annotation.Value("${exiwave.app-admin.businesses-default-on:false}") boolean businessesDefaultOn) {
        this.jdbc = jdbc;
        this.clock = clock;
        this.businessesDefaultOn = businessesDefaultOn;
    }

    /** What a switch is when no super admin has set it. Tests of business features set businesses-default-on. */
    private boolean defaultOn(String key) {
        if (BUSINESSES.equals(key)) return businessesDefaultOn;
        Def d = BY_KEY.get(key);
        return d == null || d.defaultOn();
    }

    public static boolean known(String key) { return BY_KEY.containsKey(key); }

    public boolean isOn(String key) {
        Row r = rows().get(key);
        return r == null ? defaultOn(key) : r.enabled();
    }

    /** Every switch, on or off - what the apps read to hide what's off. */
    public Map<String, Boolean> states() {
        Map<String, Boolean> m = new LinkedHashMap<>();
        for (Def d : DEFS) m.put(d.key(), isOn(d.key()));
        return m;
    }

    /** Refuses with the admin's message (or a plain default) when the switch is off. */
    public void require(String key) {
        Row r = rows().get(key);
        if (!isOn(key)) {
            String label = BY_KEY.containsKey(key) ? BY_KEY.get(key).label() : key;
            String msg = r == null ? "" : r.message();
            throw new ApiException(ErrorCode.FEATURE_DISABLED, msg.isBlank() ? label + " is turned off on ExiWave for now. Please try again later." : msg);
        }
    }

    /** Games: the all-games switch and the switch for this game. */
    public void requireGame(String gameName) {
        require("GAMES");
        if (gameName != null && known("GAME_" + gameName)) require("GAME_" + gameName);
    }

    public record View(String key, String label, String help, String group, boolean enabled, String message, UUID updatedBy, Instant updatedAt) {}

    public List<View> list() {
        Map<String, Row> rows = rows();
        List<View> out = new ArrayList<>();
        for (Def d : DEFS) {
            Row r = rows.get(d.key());
            out.add(new View(d.key(), d.label(), d.help(), d.group(), r == null ? defaultOn(d.key()) : r.enabled(), r == null ? "" : r.message(),
                    r == null ? null : r.updatedBy(), r == null ? null : r.updatedAt()));
        }
        return out;
    }

    void save(String key, boolean enabled, String message, UUID by) {
        if (!known(key)) throw ApiException.notFound("Feature switch");
        String msg = message == null ? "" : message.replaceAll("\\p{Cntrl}", " ").trim();
        if (msg.length() > 300) msg = msg.substring(0, 300);
        jdbc.update("""
                insert into app_feature_switch (key, enabled, message, updated_by, updated_at) values (?,?,?,?,?)
                on conflict (key) do update set enabled = excluded.enabled, message = excluded.message, updated_by = excluded.updated_by, updated_at = excluded.updated_at""",
                key, enabled, msg, by, Timestamp.from(clock.instant()));
        cachedAt = Instant.EPOCH;
    }

    private Map<String, Row> rows() {
        Instant now = clock.instant();
        if (Duration.between(cachedAt, now).compareTo(TTL) < 0) return cache;
        Map<String, Row> m = new HashMap<>();
        jdbc.query("select key, enabled, message, updated_by, updated_at from app_feature_switch", rs -> {
            m.put(rs.getString(1), new Row(rs.getBoolean(2), rs.getString(3), rs.getObject(4, UUID.class), rs.getTimestamp(5).toInstant()));
        });
        cache = m;
        cachedAt = now;
        return m;
    }
}
