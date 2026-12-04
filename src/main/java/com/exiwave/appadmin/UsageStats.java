package com.exiwave.appadmin;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

import java.sql.Date;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.LongAdder;

/**
 * Daily usage numbers for Admin Console → ExiWave App → Analytics (Asia/Kolkata days).
 *  - Messages: counted when the server accepts one (envelopes are deleted after delivery, so they can't be
 *    counted later). In memory, added to the day's row every minute; a crash loses at most a minute.
 *  - Everything else is recounted from the tables for today every 10 minutes and kept, so the history survives
 *    when old rows are cleaned up.
 * Counts only: no names, numbers or content.
 */
@Component
public class UsageStats {
    private static final Logger log = LoggerFactory.getLogger(UsageStats.class);
    public static final ZoneId ZONE = ZoneId.of("Asia/Kolkata");
    private final JdbcTemplate jdbc;
    private final TransactionTemplate tx;
    private final Clock clock;
    private final boolean enabled;
    private final Map<String, LongAdder> pending = new ConcurrentHashMap<>();

    public UsageStats(JdbcTemplate jdbc, TransactionTemplate tx, Clock clock, @Value("${exiwave.app-admin.stats-enabled:true}") boolean enabled) {
        this.jdbc = jdbc;
        this.tx = tx;
        this.clock = clock;
        this.enabled = enabled;
    }

    /** Count one event for today ("messages_direct", "messages_group"…). Never throws. */
    public void count(String key) {
        try { pending.computeIfAbsent(LocalDate.now(clock.withZone(ZONE)) + "|" + key, k -> new LongAdder()).increment(); }
        catch (RuntimeException ignored) { /* counting must never break sending */ }
    }

    @Scheduled(fixedDelayString = "${exiwave.app-admin.flush:PT1M}", initialDelayString = "PT30S")
    public void flushJob() { if (enabled) flush(); }

    public void flush() {
        for (String k : pending.keySet()) {
            LongAdder a = pending.get(k);
            if (a == null) continue;
            long n = a.sumThenReset();
            if (n == 0) continue;
            String[] p = k.split("\\|", 2);
            try {
                jdbc.update("insert into app_daily_stat (day, key, value) values (?,?,?) on conflict (day, key) do update set value = app_daily_stat.value + excluded.value",
                        Date.valueOf(p[0]), p[1], n);
            } catch (RuntimeException e) {
                a.add(n);
                log.warn("usage flush failed: {}", e.getClass().getSimpleName());
            }
        }
    }

    @Scheduled(fixedDelayString = "${exiwave.app-admin.snapshot:PT10M}", initialDelayString = "PT45S")
    public void snapshotJob() {
        if (!enabled) return;
        try {
            tx.executeWithoutResult(s -> {
                Boolean got = jdbc.queryForObject("select pg_try_advisory_xact_lock(92001)", Boolean.class);
                if (Boolean.TRUE.equals(got)) snapshot(LocalDate.now(clock.withZone(ZONE)));
            });
        } catch (RuntimeException e) {
            log.warn("usage snapshot failed: {}", e.getClass().getSimpleName());
        }
    }

    /** Recount one day from the tables (also used by tests and for yesterday right after midnight). */
    public void snapshot(LocalDate day) {
        Timestamp from = Timestamp.from(day.atStartOfDay(ZONE).toInstant());
        Timestamp to = Timestamp.from(day.plusDays(1).atStartOfDay(ZONE).toInstant());
        put(day, "active_users", "select count(distinct user_id) from device where last_seen_at >= ? and last_seen_at < ? and revoked_at is null", from, to);
        put(day, "sign_ups", "select count(*) from app_user where created_at >= ? and created_at < ?", from, to);
        put(day, "sign_ins", "select count(*) from login_event where created_at >= ? and created_at < ?", from, to);
        put(day, "calls", "select count(*) from call_session where created_at >= ? and created_at < ?", from, to);
        put(day, "calls_connected", "select count(*) from call_session where created_at >= ? and created_at < ? and connected_at is not null", from, to);
        put(day, "groups_created", "select count(*) from group_chat where created_at >= ? and created_at < ?", from, to);
        put(day, "status_posts", "select count(*) from status_post where created_at >= ? and created_at < ?", from, to);
        put(day, "channel_posts", "select count(*) from channel_post where created_at >= ? and created_at < ?", from, to);
        put(day, "games_finished", """
                select (select count(*) from game_challenge where finished_at >= ? and finished_at < ?)
                     + (select count(*) from game_room where state = 'FINISHED' and finished_at >= ? and finished_at < ?)""", from, to, from, to);
    }

    private void put(LocalDate day, String key, String sql, Object... args) {
        Long n = jdbc.queryForObject(sql, Long.class, args);
        // greatest(): a day's number never goes down when its source rows are later cleaned up.
        jdbc.update("insert into app_daily_stat (day, key, value) values (?,?,?) on conflict (day, key) do update set value = greatest(app_daily_stat.value, excluded.value)",
                Date.valueOf(day), key, n == null ? 0 : n);
    }

    /** For a restart: what hasn't been written yet. */
    long pendingCount() { return pending.values().stream().mapToLong(LongAdder::sum).sum(); }

    Instant now() { return clock.instant(); }
}
