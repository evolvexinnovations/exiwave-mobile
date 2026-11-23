package com.exiwave.contacts;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.UUID;

/**
 * "Groups in common" for the contact card of someone you haven't saved (tester row 72, 23 Nov):
 * the groups that BOTH you and they are current members of — e.g. "Evolve X Innovations" — or none.
 * You are a member of every group returned, so nothing is revealed that you couldn't already see.
 */
@Service
public class CommonGroupsService {
    static final int MAX = 50;
    static final String SQL = """
            select g.id, g.name from group_chat g
              join group_member a on a.group_id = g.id and a.user_id = ?
              join group_member b on b.group_id = g.id and b.user_id = ?
             where g.deleted_at is null
             order by lower(g.name), g.id
             limit ?""";

    public record CommonGroup(UUID id, String name) {}

    private final JdbcTemplate jdbc;

    public CommonGroupsService(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @Transactional(readOnly = true)
    public List<CommonGroup> between(UUID me, UUID other) {
        if (me == null || other == null || me.equals(other)) return List.of();
        return jdbc.query(SQL, (rs, i) -> new CommonGroup(rs.getObject(1, UUID.class), rs.getString(2)), me, other, MAX);
    }
}
