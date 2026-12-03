package com.exiwave.assistant.images;

import org.springframework.jdbc.core.JdbcTemplate;

import java.sql.Date;
import java.time.LocalDate;
import java.util.UUID;

/** exi_quota (V73): one row per account and allowance; a new period resets the count in the same atomic update. */
public class JdbcQuotaStore implements QuotaStore {
    private final JdbcTemplate jdbc;

    public JdbcQuotaStore(JdbcTemplate jdbc) { this.jdbc = jdbc; }

    @Override
    public boolean reserve(UUID userId, String kind, LocalDate period, int limit) {
        if (limit <= 0) return false;
        Date p = Date.valueOf(period);
        jdbc.update("insert into exi_quota(user_id, kind, used, period_start) values (?, ?, 0, ?) on conflict (user_id, kind) do nothing", userId, kind, p);
        int n = jdbc.update("""
                update exi_quota
                   set used = (case when period_start = ? then used else 0 end) + 1, period_start = ?, updated_at = now()
                 where user_id = ? and kind = ? and (case when period_start = ? then used else 0 end) < ?""", p, p, userId, kind, p, limit);
        return n == 1;
    }

    @Override
    public void refund(UUID userId, String kind, LocalDate period) {
        jdbc.update("update exi_quota set used = greatest(used - 1, 0), updated_at = now() where user_id = ? and kind = ? and period_start = ?", userId, kind, Date.valueOf(period));
    }

    @Override
    public int used(UUID userId, String kind, LocalDate period) {
        Integer n = jdbc.query("select case when period_start = ? then used else 0 end from exi_quota where user_id = ? and kind = ?",
                rs -> rs.next() ? rs.getInt(1) : 0, Date.valueOf(period), userId, kind);
        return n == null ? 0 : n;
    }

    @Override
    public void delete(UUID userId) { jdbc.update("delete from exi_quota where user_id = ?", userId); }
}
