package com.exiwave.connect.analytics;

import com.exiwave.common.error.ApiException;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.connect.access.ConnectAccess;
import com.exiwave.connect.access.OrgContext;
import com.exiwave.connect.access.Permission;
import com.exiwave.connect.access.UserDirectory;
import com.exiwave.connect.inbox.InboxService;
import com.exiwave.connect.web.ConnectDtos.UserRef;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.sql.Timestamp;
import java.time.*;
import java.util.*;

/**
 * Business analytics for one organization, computed from what ExiWave itself records — chats, handovers, replies, SLA
 * clocks, assignments and workflow runs. Nothing is estimated: a metric with no data behind it comes back as {@code null}
 * (shown as "—"), and commerce revenue is reported as unavailable because ExiWave does not receive orders or payments
 * (the shop's own order system does). Every query is scoped by {@code org_id} and uses indexed time ranges.
 *
 * <p>Filters: date range, department, agent (assignee) and workflow; trends by day, week or month. Members who are not
 * managers only see support figures for the departments they can see in the inbox.
 */
@Service
public class BusinessAnalytics {
    public record Point(String bucket, Map<String, Long> values) {}
    public record Conversations(long started, long automatedOnly, long handedOver, Double handoverRate, Double avgTurns, Map<String, Long> byStatus,
                                long shopInquiries, List<Point> trend) {}
    public record Support(long handedOver, long resolved, long expired, long open, long unassignedOpen, Double avgFirstResponseMins, Double medianFirstResponseMins,
                          Double avgResolutionMins, Double firstResponseSlaMetPct, long firstResponseBreaches, long resolutionBreaches, long escalations,
                          Map<String, Long> byDepartment, List<Point> trend) {}
    public record Agent(UserRef user, long assigned, long resolved, long replies, long notes, Double avgFirstResponseMins, long breaches) {}
    public record WorkflowStat(UUID workflowId, String name, long runs, long succeeded, long failed, Double successRate, Double avgDurationMs,
                               long waitingApproval, long chats) {}
    public record Workflows(long runs, long succeeded, long failed, Double successRate, Double avgDurationMs, List<WorkflowStat> top, List<Point> trend) {}
    public record Commerce(long publishedProducts, long shopInquiries, long productCardsSent, boolean revenueAvailable, Long actualRevenueMinor,
                           Long attributedRevenueMinor, String revenueNote) {}
    public record Report(Instant from, Instant to, String granularity, UUID departmentId, UUID agentId, UUID workflowId,
                         Conversations conversations, Support support, List<Agent> agents, Workflows workflows, Commerce commerce) {}

    /** Closed by the team or ended by the customer. Expired (the customer went quiet) and failed chats are not "resolved". */
    static final String RESOLVED = "('CLOSED','ENDED')";
    static final String CHAT_TRIGGERS = "('TRIGGER_GREETING','TRIGGER_KEYWORD','TRIGGER_MESSAGE','TRIGGER_MENU_SELECTION')";

    private final NamedParameterJdbcTemplate jdbc;
    private final ConnectAccess access;
    private final InboxService inbox;
    private final UserDirectory directory;
    private final Clock clock;

    public BusinessAnalytics(NamedParameterJdbcTemplate jdbc, ConnectAccess access, InboxService inbox, UserDirectory directory, Clock clock) {
        this.jdbc = jdbc; this.access = access; this.inbox = inbox; this.directory = directory; this.clock = clock;
    }

    @Transactional(readOnly = true)
    public Report report(AuthenticatedUser me, UUID orgId, Instant from, Instant to, String granularity, UUID departmentId, UUID agentId, UUID workflowId) {
        OrgContext ctx = access.require(me, orgId, Permission.EXECUTION_VIEW);
        Instant now = clock.instant();
        Instant t = to == null ? now : to;
        Instant f = from == null ? t.minus(Duration.ofDays(30)) : from;
        if (!f.isBefore(t)) throw ApiException.badRequest("The start of the range must be before its end.");
        if (Duration.between(f, t).toDays() > 400) throw ApiException.badRequest("Choose a range of at most 400 days.");
        String g = granularity == null ? "day" : granularity.trim().toLowerCase(Locale.ROOT);
        if (!Set.of("day", "week", "month").contains(g)) throw ApiException.badRequest("Group by day, week or month.");
        Set<UUID> visible = inbox.visibleDepartments(ctx);   // null = all
        if (departmentId != null && visible != null && !visible.contains(departmentId)) throw ApiException.forbidden("You can't see that department's figures.");

        MapSqlParameterSource p = new MapSqlParameterSource("o", ctx.orgId()).addValue("f", Timestamp.from(f)).addValue("t", Timestamp.from(t))
                .addValue("g", g).addValue("now", Timestamp.from(now));
        // Conversation filter shared by every chat query.
        StringBuilder cf = new StringBuilder("c.org_id = :o");
        if (workflowId != null) { cf.append(" and c.workflow_id = :wf"); p.addValue("wf", workflowId); }
        if (departmentId != null) { cf.append(" and c.department_id = :dept"); p.addValue("dept", departmentId); }
        if (agentId != null) { cf.append(" and c.assignee_user_id = :agent"); p.addValue("agent", agentId); }
        if (visible != null) {
            cf.append(" and (c.department_id is null or c.assignee_user_id = :me").append(visible.isEmpty() ? "" : " or c.department_id in (:vis)").append(")");
            p.addValue("me", ctx.userId());
            if (!visible.isEmpty()) p.addValue("vis", visible);
        }
        String cw = cf.toString();
        return new Report(f, t, g, departmentId, agentId, workflowId, conversations(p, cw), support(p, cw), agents(p, cw), workflows(p, workflowId),
                commerce(p));
    }

    // ------------------------------------------------------------------ conversations

    private Conversations conversations(MapSqlParameterSource p, String cw) {
        String range = cw + " and c.started_at >= :f and c.started_at < :t";
        Map<String, Object> m = jdbc.queryForMap("select count(*) started, count(*) filter (where c.handoff_at is null and c.status not in ('ACTIVE')) automated, "
                + "count(*) filter (where c.handoff_at is not null) handed, avg(c.turns) filter (where c.workflow_id is not null) turns, "
                + "count(*) filter (where c.workflow_id is null) shop from connect_conversation c where " + range, p);
        long started = num(m.get("started")), handed = num(m.get("handed"));
        Map<String, Long> byStatus = new TreeMap<>();
        jdbc.query("select c.status, count(*) from connect_conversation c where " + range + " group by 1", p, rs -> { byStatus.put(rs.getString(1), rs.getLong(2)); });
        List<Point> trend = trend("select to_char(date_trunc(:g, c.started_at at time zone 'UTC'), 'YYYY-MM-DD') b, count(*) started, count(*) filter (where c.handoff_at is not null) handed "
                + "from connect_conversation c where " + range + " group by 1 order by 1", p, "started", "handed");
        return new Conversations(started, num(m.get("automated")), handed, started == 0 ? null : round(100.0 * handed / started),
                m.get("turns") == null ? null : round(((Number) m.get("turns")).doubleValue()), byStatus, num(m.get("shop")), trend);
    }

    // ------------------------------------------------------------------ support (handed-over chats)

    private Support support(MapSqlParameterSource p, String cw) {
        String range = cw + " and c.handoff_at is not null and c.handoff_at >= :f and c.handoff_at < :t";
        Map<String, Object> m = jdbc.queryForMap("select count(*) handed, "
                + "count(*) filter (where c.status in " + RESOLVED + ") resolved, count(*) filter (where c.status in ('EXPIRED','FAILED')) expired, "
                + "avg(extract(epoch from c.first_response_at - c.handoff_at) / 60.0) filter (where c.first_response_at is not null) afr, "
                + "percentile_cont(0.5) within group (order by extract(epoch from c.first_response_at - c.handoff_at) / 60.0) filter (where c.first_response_at is not null) mfr, "
                + "avg(extract(epoch from c.ended_at - c.handoff_at) / 60.0) filter (where c.status in " + RESOLVED + " and c.ended_at is not null) ares, "
                + "count(*) filter (where c.sla_first_due_at is not null and c.first_response_at is not null) measured, "
                + "count(*) filter (where c.sla_first_due_at is not null and c.first_response_at is not null and c.first_response_at <= c.sla_first_due_at) met, "
                + "count(*) filter (where c.sla_first_breached_at is not null) fb, count(*) filter (where c.sla_resolution_breached_at is not null) rb, "
                + "count(*) filter (where c.escalated_at is not null) esc "
                + "from connect_conversation c where " + range, p);
        Map<String, Object> now = jdbc.queryForMap("select count(*) open, count(*) filter (where c.assignee_user_id is null) unassigned "
                + "from connect_conversation c where " + cw + " and c.status = 'HANDOFF'", p);
        long measured = num(m.get("measured"));
        Map<String, Long> byDept = new LinkedHashMap<>();
        jdbc.query("select coalesce(d.name, 'No department'), count(*) from connect_conversation c left join connect_department d on d.id = c.department_id where "
                + range + " group by 1 order by 2 desc", p, rs -> { byDept.put(rs.getString(1), rs.getLong(2)); });
        List<Point> trend = trend("select to_char(date_trunc(:g, c.handoff_at at time zone 'UTC'), 'YYYY-MM-DD') b, count(*) handed, count(*) filter (where c.status in " + RESOLVED + ") resolved, "
                + "count(*) filter (where c.sla_first_breached_at is not null or c.sla_resolution_breached_at is not null) breached "
                + "from connect_conversation c where " + range + " group by 1 order by 1", p, "handed", "resolved", "breached");
        return new Support(num(m.get("handed")), num(m.get("resolved")), num(m.get("expired")), num(now.get("open")), num(now.get("unassigned")), dbl(m.get("afr")), dbl(m.get("mfr")),
                dbl(m.get("ares")), measured == 0 ? null : round(100.0 * num(m.get("met")) / measured), num(m.get("fb")), num(m.get("rb")), num(m.get("esc")), byDept, trend);
    }

    // ------------------------------------------------------------------ agents

    private List<Agent> agents(MapSqlParameterSource p, String cw) {
        String range = cw + " and c.handoff_at is not null and c.handoff_at >= :f and c.handoff_at < :t";
        Map<UUID, long[]> counts = new LinkedHashMap<>();
        Map<UUID, Double> frt = new HashMap<>();
        jdbc.query("select c.assignee_user_id, count(*), count(*) filter (where c.status in " + RESOLVED + "), "
                + "count(*) filter (where c.sla_first_breached_at is not null or c.sla_resolution_breached_at is not null), "
                + "avg(extract(epoch from c.first_response_at - c.handoff_at) / 60.0) filter (where c.first_response_at is not null) "
                + "from connect_conversation c where " + range + " and c.assignee_user_id is not null group by 1 order by 2 desc limit 100", p, rs -> {
            UUID u = rs.getObject(1, UUID.class);
            counts.put(u, new long[]{rs.getLong(2), rs.getLong(3), rs.getLong(4), 0, 0});
            double v = rs.getDouble(5);
            if (!rs.wasNull()) frt.put(u, round(v));
        });
        // replies and notes are attributed to whoever wrote them, inside the same chats
        jdbc.query("select m.author_user_id, count(*) from connect_conversation_message m join connect_conversation c on c.id = m.conversation_id "
                + "where " + range + " and m.direction = 'OUT' and m.author_user_id is not null and m.created_at >= :f and m.created_at < :t group by 1", p, rs -> {
            counts.computeIfAbsent(rs.getObject(1, UUID.class), k -> new long[5])[3] = rs.getLong(2);
        });
        jdbc.query("select n.author_user_id, count(*) from connect_conversation_note n join connect_conversation c on c.id = n.conversation_id "
                + "where " + range + " and n.created_at >= :f and n.created_at < :t group by 1", p, rs -> {
            counts.computeIfAbsent(rs.getObject(1, UUID.class), k -> new long[5])[4] = rs.getLong(2);
        });
        Map<UUID, UserRef> refs = directory.refs(counts.keySet());
        return counts.entrySet().stream().map(e -> new Agent(refs.getOrDefault(e.getKey(), new UserRef(e.getKey(), null, null)), e.getValue()[0], e.getValue()[1],
                e.getValue()[3], e.getValue()[4], frt.get(e.getKey()), e.getValue()[2])).toList();
    }

    // ------------------------------------------------------------------ workflows

    private Workflows workflows(MapSqlParameterSource p, UUID workflowId) {
        String wf = workflowId == null ? "" : " and e.workflow_id = :wf";
        // Background runs only: a chat's run lasts as long as the chat, so it would distort durations (chats are counted under Conversations).
        String range = "e.org_id = :o and e.test_run = false and e.created_at >= :f and e.created_at < :t and e.trigger_type not in " + CHAT_TRIGGERS + wf;
        Map<String, Object> m = jdbc.queryForMap("select count(*) runs, count(*) filter (where e.status = 'SUCCEEDED') ok, "
                + "count(*) filter (where e.status in ('FAILED','TIMED_OUT')) bad, avg(e.duration_ms) filter (where e.duration_ms is not null) dur "
                + "from workflow_execution e where " + range, p);
        long ok = num(m.get("ok")), bad = num(m.get("bad"));
        Map<UUID, Long> chats = new HashMap<>();
        jdbc.query("select c.workflow_id, count(*) from connect_conversation c where c.org_id = :o and c.workflow_id is not null and c.started_at >= :f and c.started_at < :t"
                + (workflowId == null ? "" : " and c.workflow_id = :wf") + " group by 1", p, rs -> { chats.put(rs.getObject(1, UUID.class), rs.getLong(2)); });
        List<WorkflowStat> top = jdbc.query("select e.workflow_id, w.name, count(*), count(*) filter (where e.status = 'SUCCEEDED'), "
                + "count(*) filter (where e.status in ('FAILED','TIMED_OUT')), avg(e.duration_ms) filter (where e.duration_ms is not null), "
                + "count(*) filter (where e.status = 'WAITING_APPROVAL') "
                + "from workflow_execution e join workflow w on w.id = e.workflow_id where " + range + " group by 1, 2 order by 3 desc limit 20", p, (rs, i) -> {
            long s = rs.getLong(4), fl = rs.getLong(5);
            double d = rs.getDouble(6);
            Double avg = rs.wasNull() ? null : round(d);
            UUID id = rs.getObject(1, UUID.class);
            return new WorkflowStat(id, rs.getString(2), rs.getLong(3), s, fl, s + fl == 0 ? null : round(100.0 * s / (s + fl)), avg, rs.getLong(7), chats.getOrDefault(id, 0L));
        });
        List<Point> trend = trend("select to_char(date_trunc(:g, e.created_at at time zone 'UTC'), 'YYYY-MM-DD') b, count(*) runs, count(*) filter (where e.status = 'SUCCEEDED') succeeded, "
                + "count(*) filter (where e.status in ('FAILED','TIMED_OUT')) failed from workflow_execution e where " + range + " group by 1 order by 1", p, "runs", "succeeded", "failed");
        return new Workflows(num(m.get("runs")), ok, bad, ok + bad == 0 ? null : round(100.0 * ok / (ok + bad)), dbl(m.get("dur")), top, trend);
    }

    // ------------------------------------------------------------------ commerce (only what ExiWave can verify)

    private Commerce commerce(MapSqlParameterSource p) {
        long products = num(jdbc.queryForObject("select count(*) from catalog_item where org_id = :o and status = 'PUBLISHED' and type = 'PRODUCT'", p, Long.class));
        long inquiries = num(jdbc.queryForObject("select count(*) from connect_conversation c where c.org_id = :o and c.workflow_id is null and c.started_at >= :f and c.started_at < :t", p, Long.class));
        long cards = num(jdbc.queryForObject("select count(*) from audit_event where org_id = :o and action = 'CONVERSATION_REPLIED' and metadata = 'product' "
                + "and occurred_at >= :f and occurred_at < :t", p, Long.class));
        return new Commerce(products, inquiries, cards, false, null, null,
                "Revenue isn't shown: orders and payments happen in your own store or order system, and ExiWave doesn't receive them. "
                        + "Actual revenue needs a verified order feed; attributed revenue (sales after a chat) needs the order to carry the chat reference.");
    }

    // ------------------------------------------------------------------ helpers

    private List<Point> trend(String sql, MapSqlParameterSource p, String... cols) {
        Map<String, Map<String, Long>> got = new HashMap<>();
        jdbc.query(sql, p, rs -> {
            Map<String, Long> v = new LinkedHashMap<>();
            for (int k = 0; k < cols.length; k++) v.put(cols[k], rs.getLong(k + 2));
            got.put(rs.getString(1), v);
        });
        Instant f = ((Timestamp) p.getValue("f")).toInstant(), t = ((Timestamp) p.getValue("t")).toInstant();
        return buckets(f, t, (String) p.getValue("g")).stream().map(b -> {
            Map<String, Long> v = got.get(b);
            if (v == null) { v = new LinkedHashMap<>(); for (String c : cols) v.put(c, 0L); }   // quiet periods show as zero, not as a gap
            return new Point(b, v);
        }).toList();
    }

    /** Every day / week (Monday) / month bucket from {@code f} to {@code t}, as the database's date_trunc labels them (UTC). */
    static List<String> buckets(Instant f, Instant t, String g) {
        LocalDate d = f.atZone(ZoneOffset.UTC).toLocalDate(), end = t.atZone(ZoneOffset.UTC).toLocalDate();
        d = switch (g) { case "week" -> d.with(DayOfWeek.MONDAY); case "month" -> d.withDayOfMonth(1); default -> d; };
        List<String> out = new ArrayList<>();
        while (!d.isAfter(end) && out.size() < 500) {
            out.add(d.toString());
            d = switch (g) { case "week" -> d.plusWeeks(1); case "month" -> d.plusMonths(1); default -> d.plusDays(1); };
        }
        return out;
    }

    private static long num(Object o) { return o == null ? 0 : ((Number) o).longValue(); }
    private static Double dbl(Object o) { return o == null ? null : round(((Number) o).doubleValue()); }
    private static double round(double v) { return Math.round(v * 10.0) / 10.0; }
}
