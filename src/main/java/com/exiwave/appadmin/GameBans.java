package com.exiwave.appadmin;

import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.UUID;

/** A player an admin took out of games (cheating, abuse). Checked when they start or join a game. */
@Service
public class GameBans {
    private static final DateTimeFormatter DAY = DateTimeFormatter.ofPattern("d MMM yyyy").withZone(ZoneId.of("Asia/Kolkata"));
    private final JdbcTemplate jdbc;
    private final Clock clock;

    public GameBans(JdbcTemplate jdbc, Clock clock) {
        this.jdbc = jdbc;
        this.clock = clock;
    }

    public void requireAllowed(UUID userId) {
        Timestamp now = Timestamp.from(clock.instant());
        Instant until = jdbc.query("select until from game_ban where user_id = ? and (until is null or until > ?)",
                rs -> rs.next() ? (rs.getTimestamp(1) == null ? Instant.MAX : rs.getTimestamp(1).toInstant()) : null, userId, now);
        if (until == null) return;
        throw new ApiException(ErrorCode.FEATURE_DISABLED, until.equals(Instant.MAX)
                ? "You can't play games on ExiWave right now."
                : "You can't play games on ExiWave until " + DAY.format(until) + ".");
    }

    /** True when one of these people is banned (an invitation to them is refused too). */
    public boolean banned(UUID userId) {
        Integer n = jdbc.queryForObject("select count(*) from game_ban where user_id = ? and (until is null or until > ?)", Integer.class,
                userId, Timestamp.from(clock.instant()));
        return n != null && n > 0;
    }
}
