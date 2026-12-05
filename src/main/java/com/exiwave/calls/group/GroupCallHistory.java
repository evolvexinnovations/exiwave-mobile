package com.exiwave.calls.group;

import com.exiwave.common.error.ApiException;
import com.exiwave.common.security.AuthenticatedUser;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

/**
 * 5 Dec (owner): group calls were nowhere to be seen once they ended, neither in the group nor in Calls. Past group
 * calls, for the groups I'm in now, from the time I joined each group. "joined" and "myDurationMs" are about me:
 * a call I never joined shows as missed.
 */
@Service
public class GroupCallHistory {
    public record Item(UUID id, UUID groupId, String groupName, UUID startedBy, String media, String state,
                       Instant createdAt, Instant endedAt, boolean joined, long myDurationMs, int peakParticipants) {}

    private static final int MAX = 100;
    private final JdbcTemplate jdbc;

    public GroupCallHistory(JdbcTemplate jdbc) { this.jdbc = jdbc; }

    private static final String SELECT = """
            select c.id, c.group_id, g.name, c.started_by, c.media, c.state, c.created_at, c.ended_at, c.peak_participants,
                   p.joined_at as my_joined, p.left_at as my_left
              from group_call c
              join group_chat g on g.id = c.group_id and g.deleted_at is null
              join group_member m on m.group_id = c.group_id and m.user_id = ? and c.created_at >= m.joined_at
              left join group_call_participant p on p.call_id = c.id and p.user_id = ?
             where not exists (select 1 from call_log_hidden h where h.user_id = m.user_id and h.call_id = c.id)
            """;

    /** All my groups' calls, newest first. */
    @Transactional(readOnly = true)
    public List<Item> mine(AuthenticatedUser me, int size) {
        int n = Math.max(1, Math.min(MAX, size));
        return jdbc.query(SELECT + " order by c.created_at desc limit ?", this::row, me.userId(), me.userId(), n);
    }

    /** One group's calls (for the call cards inside the group), newest first. */
    @Transactional(readOnly = true)
    public List<Item> forGroup(AuthenticatedUser me, UUID groupId, int size) {
        Integer member = jdbc.queryForObject("select count(*) from group_member where group_id = ? and user_id = ?", Integer.class, groupId, me.userId());
        if (member == null || member == 0) throw ApiException.forbidden("You are not in this group.");
        int n = Math.max(1, Math.min(MAX, size));
        return jdbc.query(SELECT + " and c.group_id = ? order by c.created_at desc limit ?", this::row, me.userId(), me.userId(), groupId, n);
    }

    private Item row(ResultSet rs, int i) throws SQLException {
        Instant created = ts(rs, "created_at"), ended = ts(rs, "ended_at"), joinedAt = ts(rs, "my_joined"), leftAt = ts(rs, "my_left");
        boolean joined = joinedAt != null;
        // A participant row keeps the LAST join (rejoin resets it); the time in the call is from then to leaving.
        Instant until = leftAt != null ? leftAt : ended;
        long ms = joined && until != null && until.isAfter(joinedAt) ? until.toEpochMilli() - joinedAt.toEpochMilli() : 0;
        return new Item(rs.getObject("id", UUID.class), rs.getObject("group_id", UUID.class), rs.getString("name"),
                rs.getObject("started_by", UUID.class), rs.getString("media"), rs.getString("state"), created, ended,
                joined, ms, rs.getInt("peak_participants"));
    }

    private static Instant ts(ResultSet rs, String col) throws SQLException {
        Timestamp t = rs.getTimestamp(col);
        return t == null ? null : t.toInstant();
    }
}
