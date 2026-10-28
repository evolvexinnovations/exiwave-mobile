package com.exiwave.connect.admin;

import com.exiwave.common.audit.AuditEvent;
import com.exiwave.common.audit.AuditEventRepository;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.connect.access.ConnectAccess;
import com.exiwave.connect.access.OrgContext;
import com.exiwave.connect.access.Permission;
import com.exiwave.connect.access.UserDirectory;
import com.exiwave.connect.domain.*;
import com.exiwave.connect.domain.ConnectEnums.*;
import com.exiwave.connect.engine.ExecutionService;
import com.exiwave.connect.integration.ConnectorService;
import com.exiwave.connect.web.ConnectDtos.*;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.sql.Timestamp;
import java.time.*;
import java.util.*;

/**
 * Dashboards computed from persisted data only. Anything that cannot be measured from inside the
 * platform (e.g. external uptime) is returned with {@code available=false} instead of a number.
 */
@Service
public class AnalyticsService {
    private static final Set<String> ADMIN_ACTION_PREFIXES = Set.of("ORG_", "WORKFLOW_", "CONNECTOR_", "SERVICE_", "API_KEY_", "PLATFORM_", "ACCOUNT_SUSP", "WEBHOOK_");

    private final NamedParameterJdbcTemplate jdbc;
    private final ConnectRepositories.Executions executions;
    private final ConnectRepositories.Workflows workflows;
    private final ConnectRepositories.Connectors connectors;
    private final ConnectRepositories.Tasks tasks;
    private final ConnectRepositories.Invitations invitations;
    private final ConnectRepositories.Organizations orgs;
    private final ConnectRepositories.Requests requests;
    private final ConnectRepositories.Services services;
    private final ConnectRepositories.Heartbeats heartbeats;
    private final AuditEventRepository audit;
    private final AuditQueryService auditQuery;
    private final ConnectorService connectorService;
    private final ConnectAccess access;
    private final UserDirectory directory;
    private final StringRedisTemplate redis;
    private final Clock clock;

    public AnalyticsService(NamedParameterJdbcTemplate jdbc, ConnectRepositories.Executions executions, ConnectRepositories.Workflows workflows,
                            ConnectRepositories.Connectors connectors, ConnectRepositories.Tasks tasks, ConnectRepositories.Invitations invitations,
                            ConnectRepositories.Organizations orgs, ConnectRepositories.Requests requests, ConnectRepositories.Services services,
                            ConnectRepositories.Heartbeats heartbeats, AuditEventRepository audit, AuditQueryService auditQuery, ConnectorService connectorService,
                            ConnectAccess access, UserDirectory directory, StringRedisTemplate redis, Clock clock) {
        this.jdbc = jdbc;
        this.executions = executions;
        this.workflows = workflows;
        this.connectors = connectors;
        this.tasks = tasks;
        this.invitations = invitations;
        this.orgs = orgs;
        this.requests = requests;
        this.services = services;
        this.heartbeats = heartbeats;
        this.audit = audit;
        this.auditQuery = auditQuery;
        this.connectorService = connectorService;
        this.access = access;
        this.directory = directory;
        this.redis = redis;
        this.clock = clock;
    }

    record Range(Instant from, Instant to) {}

    Range range(Instant from, Instant to) {
        Instant t = to == null ? clock.instant() : to;
        Instant f = from == null ? t.minus(Duration.ofDays(7)) : from;
        if (!f.isBefore(t)) f = t.minus(Duration.ofDays(1));
        if (Duration.between(f, t).toDays() > 366) f = t.minus(Duration.ofDays(366));
        return new Range(f, t);
    }

    // ---------------------------------------------------------------- Connect (organization) dashboard
    @Transactional(readOnly = true)
    public ConnectDashboard connect(AuthenticatedUser me, UUID orgId, Instant from, Instant to) {
        OrgContext ctx = access.require(me, orgId, Permission.EXECUTION_VIEW);
        Range r = range(from, to);
        MapSqlParameterSource p = new MapSqlParameterSource().addValue("org", ctx.orgId()).addValue("from", Timestamp.from(r.from())).addValue("to", Timestamp.from(r.to()));
        Map<String, Long> byStatus = new LinkedHashMap<>();
        for (ExecutionStatus s : ExecutionStatus.values()) byStatus.put(s.name(), 0L);
        jdbc.query("select status, count(*) c from workflow_execution where org_id = :org and test_run = false and created_at >= :from and created_at < :to group by status", p,
                rs -> { byStatus.put(rs.getString("status"), rs.getLong("c")); });
        long total = byStatus.values().stream().mapToLong(Long::longValue).sum();
        long ok = byStatus.get("SUCCEEDED"), failed = byStatus.get("FAILED") + byStatus.get("TIMED_OUT");
        Double avg = jdbc.queryForObject("select avg(duration_ms) from workflow_execution where org_id = :org and test_run = false and created_at >= :from and created_at < :to and duration_ms is not null", p, Double.class);
        List<Series> trends = dailySeries(r, "select date_trunc('day', created_at) d, count(*) c, sum(case when status = 'SUCCEEDED' then 1 else 0 end) s, "
                + "sum(case when status in ('FAILED','TIMED_OUT') then 1 else 0 end) f from workflow_execution where org_id = :org and test_run = false and created_at >= :from and created_at < :to group by 1",
                p, List.of("Executions", "Succeeded", "Failed"), List.of("c", "s", "f"));
        var recentPage = executions.findAll(ExecutionService.spec(ctx.orgId(), new ExecutionService.Filter(null, null, null, null, null, false)),
                PageRequest.of(0, 8, Sort.by(Sort.Direction.DESC, "createdAt")));
        Map<UUID, String> names = new HashMap<>();
        workflows.findByIdIn(recentPage.getContent().stream().map(WorkflowExecution::getWorkflowId).distinct().toList()).forEach(w -> names.put(w.getId(), w.getName()));
        Map<UUID, UserRef> refs = directory.refs(recentPage.getContent().stream().map(WorkflowExecution::getTriggeredBy).toList());
        List<ExecutionView> recent = recentPage.getContent().stream().map(e -> ExecutionService.view(e, names.get(e.getWorkflowId()), refs.get(e.getTriggeredBy()))).toList();
        return new ConnectDashboard(total, ok, failed, ok + failed == 0 ? null : round(ok * 100.0 / (ok + failed)), avg == null ? null : round(avg),
                workflows.countByOrgIdAndStatus(ctx.orgId(), WorkflowStatus.PUBLISHED),
                executions.countByOrgIdAndStatusIn(ctx.orgId(), List.of(ExecutionStatus.RUNNING)), executions.countByOrgIdAndStatusIn(ctx.orgId(), List.of(ExecutionStatus.QUEUED)),
                recent, trends, byStatus, tasks.countByOrgIdAndStatus(ctx.orgId(), TaskStatus.OPEN),
                connectors.countByOrgIdAndStatus(ctx.orgId(), ConnectorStatus.CONNECTED), connectors.countByOrgIdAndStatus(ctx.orgId(), ConnectorStatus.FAILING), r.from(), r.to());
    }

    // ---------------------------------------------------------------- Admin Console overview
    @Transactional(readOnly = true)
    public AdminOverview overview(AuthenticatedUser me, Instant from, Instant to) {
        access.requirePlatform(me);
        Range r = range(from, to);
        Duration len = Duration.between(r.from(), r.to());
        MapSqlParameterSource p = new MapSqlParameterSource().addValue("from", Timestamp.from(r.from())).addValue("to", Timestamp.from(r.to()))
                .addValue("pfrom", Timestamp.from(r.from().minus(len))).addValue("day", Timestamp.from(clock.instant().minus(Duration.ofDays(1))));

        long users = count("select count(*) from app_user where state <> 'DELETED'", p);
        long newUsers = count("select count(*) from app_user where state <> 'DELETED' and created_at >= :from and created_at < :to", p);
        long orgCount = count("select count(*) from organization where status <> 'ARCHIVED'", p);
        long newOrgs = count("select count(*) from organization where created_at >= :from and created_at < :to", p);
        long activeWf = workflows.countByStatus(WorkflowStatus.PUBLISHED);
        long publishedInRange = count("select count(*) from workflow_version where published_at >= :from and published_at < :to", p);
        long liveConnected = count("select count(*) from connector where status = 'CONNECTED' and mode = 'LIVE'", p);
        long connectorTotal = count("select count(*) from connector where status <> 'DISABLED'", p);
        long sandboxConnected = count("select count(*) from connector where status = 'CONNECTED' and mode = 'SANDBOX'", p);
        long messages = count("select count(*) from connect_notification where created_at >= :from and created_at < :to", p);
        long prevMessages = count("select count(*) from connect_notification where created_at >= :pfrom and created_at < :from", p);
        long simulatedMessages = count("select count(*) from connect_notification where status = 'SIMULATED' and created_at >= :from and created_at < :to", p);
        long execs = count("select count(*) from workflow_execution where test_run = false and created_at >= :from and created_at < :to", p);
        long prevExecs = count("select count(*) from workflow_execution where test_run = false and created_at >= :pfrom and created_at < :from", p);

        List<Kpi> kpis = List.of(
                new Kpi("users", "Total Users", users, null, null, users - newUsers > 0 ? round(newUsers * 100.0 / (users - newUsers)) : null, newUsers + " new in period", true),
                new Kpi("organizations", "Organizations", orgCount, null, null, null, newOrgs + " new in period", true),
                new Kpi("workflows", "Active Workflows", activeWf, null, null, null, publishedInRange + " publications in period", true),
                new Kpi("systems", "Connected Systems", liveConnected, null, null, null, "verified live of " + connectorTotal + (sandboxConnected > 0 ? " (+" + sandboxConnected + " sandbox)" : ""), true),
                new Kpi("uptime", "Platform Uptime", null, null, "%", null, "Not measured in-platform — needs external uptime monitoring", false),
                new Kpi("messages", "Messages Processed", messages, null, null, change(messages, prevMessages), simulatedMessages > 0 ? simulatedMessages + " simulated" : "in period", true),
                new Kpi("executions", "Workflow Executions", execs, null, null, change(execs, prevExecs), "in period", true));

        List<Series> usage = dailySeries(r, "select d, sum(w) w, sum(m) m, sum(a) a from ("
                + " select date_trunc('day', created_at) d, count(*) w, 0 m, 0 a from workflow_execution where test_run = false and created_at >= :from and created_at < :to group by 1"
                + " union all select date_trunc('day', created_at), 0, count(*), 0 from connect_notification where created_at >= :from and created_at < :to group by 1"
                + " union all select date_trunc('day', created_at), 0, 0, count(*) from connector_call where created_at >= :from and created_at < :to group by 1) x group by d",
                p, List.of("Workflows", "Messages", "API Calls"), List.of("w", "m", "a"));

        List<String> alerts = new ArrayList<>();
        List<HealthItem> health = health(p, alerts);
        for (Connector c : connectors.findAll((rt, q, cb) -> cb.equal(rt.get("status"), ConnectorStatus.FAILING)))
            alerts.add("Connector \"" + c.getName() + "\" is failing" + (c.getLastError() == null ? "" : ": " + c.getLastError()));
        jdbc.query("select w.name, count(*) c from workflow_execution e join workflow w on w.id = e.workflow_id where e.test_run = false and e.status in ('FAILED','TIMED_OUT') "
                + "and e.created_at >= :day group by w.name having count(*) >= 3 order by c desc limit 5", p, rs -> { alerts.add("Workflow \"" + rs.getString(1) + "\" failed " + rs.getLong(2) + " times in 24h"); });

        List<AuditEvent> recentAudit = audit.findAll((rt, q, cb) -> cb.and(cb.equal(rt.get("outcome"), "SUCCESS"),
                cb.or(ADMIN_ACTION_PREFIXES.stream().map(px -> cb.like(rt.get("action"), px + "%")).toArray(jakarta.persistence.criteria.Predicate[]::new))),
                PageRequest.of(0, 6, Sort.by(Sort.Direction.DESC, "occurredAt"))).getContent();

        Pending pending = new Pending(workflows.countByStatus(WorkflowStatus.PENDING_APPROVAL), invitations.countByStatusAndExpiresAtAfter(InvitationStatus.PENDING, clock.instant()),
                alerts.size(), connectors.countByStatus(ConnectorStatus.UNVERIFIED));

        List<TopService> top = new ArrayList<>();
        List<Object[]> rows = requests.topServices(clock.instant().minus(Duration.ofDays(30)), PageRequest.of(0, 5));
        Map<UUID, ServiceDefinition> svc = new HashMap<>();
        services.findByIdIn(rows.stream().map(x -> (UUID) x[0]).toList()).forEach(s -> svc.put(s.getId(), s));
        Map<UUID, String> orgNames = new HashMap<>();
        orgs.findByIdIn(svc.values().stream().map(ServiceDefinition::getOrgId).distinct().toList()).forEach(o -> orgNames.put(o.getId(), o.getName()));
        for (Object[] x : rows) {
            ServiceDefinition s = svc.get((UUID) x[0]);
            long n = ((Number) x[1]).longValue(), good = ((Number) x[2]).longValue(), bad = ((Number) x[3]).longValue();
            top.add(new TopService((UUID) x[0], s == null ? "Deleted service" : s.getName(), s == null ? null : orgNames.get(s.getOrgId()), n, good + bad == 0 ? null : round(good * 100.0 / (good + bad))));
        }
        List<Slice> slices = new ArrayList<>();
        for (Object[] x : orgs.countByCategory()) slices.add(new Slice(((OrgCategory) x[0]).name(), ((Number) x[1]).longValue()));
        slices.sort(Comparator.comparingLong(Slice::value).reversed());
        List<ConnectorView> integrations = connectorService.views(connectors.findTop12ByOrderByUpdatedAtDesc().stream().filter(c -> c.getStatus() != ConnectorStatus.DISABLED).limit(6).toList());
        return new AdminOverview(kpis, usage, health, auditQuery.views(recentAudit), pending, top, slices, integrations, alerts, r.from(), r.to());
    }

    private List<HealthItem> health(MapSqlParameterSource p, List<String> alerts) {
        List<HealthItem> out = new ArrayList<>();
        Instant now = clock.instant();
        // workflow engine
        Instant lastBeat = heartbeats.findAll().stream().map(EngineHeartbeat::getBeatAt).max(Comparator.naturalOrder()).orElse(null);
        Instant oldestQueued = executions.oldestQueued();
        long ok24 = count("select count(*) from workflow_execution where test_run = false and status = 'SUCCEEDED' and finished_at >= :day", p);
        long bad24 = count("select count(*) from workflow_execution where test_run = false and status in ('FAILED','TIMED_OUT') and finished_at >= :day", p);
        boolean engineAlive = lastBeat != null && lastBeat.isAfter(now.minusSeconds(60));
        boolean backlog = oldestQueued != null && oldestQueued.isBefore(now.minus(Duration.ofMinutes(5)));
        if (!engineAlive) alerts.add("Workflow engine heartbeat missing");
        if (backlog) alerts.add("Executions have been queued for more than 5 minutes");
        out.add(new HealthItem("Workflow Engine", !engineAlive ? "DOWN" : backlog ? "DEGRADED" : "HEALTHY",
                engineAlive ? "Worker heartbeat " + Duration.between(lastBeat, now).toSeconds() + "s ago" : "No worker heartbeat in the last 60s",
                ok24 + bad24 == 0 ? null : round(ok24 * 100.0 / (ok24 + bad24)), ok24 + bad24 == 0 ? "No executions in 24h" : "success, 24h"));
        // integration gateway
        long callsOk = count("select count(*) from connector_call where outcome in ('SUCCESS','SIMULATED') and created_at >= :day", p);
        long callsAll = count("select count(*) from connector_call where created_at >= :day", p);
        Double callRate = callsAll == 0 ? null : round(callsOk * 100.0 / callsAll);
        out.add(new HealthItem("Integration Gateway", callRate == null || callRate >= 95 ? "HEALTHY" : callRate >= 80 ? "DEGRADED" : "UNHEALTHY",
                callsAll + " outbound calls in 24h", callRate, callRate == null ? "No traffic in 24h" : "success, 24h"));
        // notifications
        long nOk = count("select count(*) from connect_notification where status <> 'FAILED' and created_at >= :day", p);
        long nAll = count("select count(*) from connect_notification where created_at >= :day", p);
        Double nRate = nAll == 0 ? null : round(nOk * 100.0 / nAll);
        out.add(new HealthItem("Notification Service", nRate == null || nRate >= 95 ? "HEALTHY" : nRate >= 80 ? "DEGRADED" : "UNHEALTHY",
                nAll + " messages in 24h", nRate, nRate == null ? "No traffic in 24h" : "delivered, 24h"));
        // API gateway (public triggers)
        long accepted = count("select count(*) from workflow_execution where trigger_type in ('TRIGGER_API','TRIGGER_WEBHOOK') and created_at >= :day", p);
        long rejected = count("select count(*) from audit_event where action in ('API_KEY_REJECTED','WEBHOOK_SIGNATURE_INVALID','API_TRIGGER_DENIED') and occurred_at >= :day", p);
        out.add(new HealthItem("API Gateway", "HEALTHY", accepted + " accepted / " + rejected + " rejected requests in 24h",
                accepted + rejected == 0 ? null : round(accepted * 100.0 / (accepted + rejected)), accepted + rejected == 0 ? "No traffic in 24h" : "accepted, 24h"));
        // database
        long t0 = System.nanoTime();
        String dbStatus;
        try {
            jdbc.getJdbcTemplate().queryForObject("select 1", Integer.class);
            dbStatus = "HEALTHY";
        } catch (RuntimeException e) {
            dbStatus = "DOWN";
        }
        double dbMs = (System.nanoTime() - t0) / 1_000_000.0;
        out.add(new HealthItem("Database", dbStatus.equals("HEALTHY") && dbMs > 250 ? "DEGRADED" : dbStatus, "PostgreSQL round trip", round(dbMs), "ms"));
        // cache
        long r0 = System.nanoTime();
        String cache;
        try {
            Object pong = redis.execute((org.springframework.data.redis.core.RedisCallback<String>) c -> c.ping());
            cache = "PONG".equalsIgnoreCase(String.valueOf(pong)) ? "HEALTHY" : "DEGRADED";
        } catch (RuntimeException e) {
            cache = "DEGRADED";
        }
        out.add(new HealthItem("Cache (Redis)", cache, cache.equals("HEALTHY") ? "Rate limits & sessions cache" : "Unreachable — rate limits fall back to per-instance windows",
                round((System.nanoTime() - r0) / 1_000_000.0), "ms"));
        return out;
    }

    private List<Series> dailySeries(Range r, String sql, MapSqlParameterSource p, List<String> names, List<String> cols) {
        LocalDate start = LocalDate.ofInstant(r.from(), ZoneOffset.UTC), end = LocalDate.ofInstant(r.to().minusMillis(1), ZoneOffset.UTC);
        Map<LocalDate, long[]> byDay = new TreeMap<>();
        for (LocalDate d = start; !d.isAfter(end); d = d.plusDays(1)) byDay.put(d, new long[cols.size()]);
        jdbc.query(sql, p, rs -> {
            LocalDate d = rs.getTimestamp(1).toInstant().atZone(ZoneOffset.UTC).toLocalDate();
            long[] v = byDay.get(d);
            if (v != null) for (int i = 0; i < cols.size(); i++) v[i] += rs.getLong(cols.get(i));
        });
        List<Series> out = new ArrayList<>();
        for (int i = 0; i < names.size(); i++) {
            List<Point> pts = new ArrayList<>();
            for (var e : byDay.entrySet()) pts.add(new Point(e.getKey().toString(), e.getValue()[i]));
            out.add(new Series(names.get(i), pts));
        }
        return out;
    }

    private long count(String sql, MapSqlParameterSource p) {
        Long v = jdbc.queryForObject(sql, p, Long.class);
        return v == null ? 0 : v;
    }

    private static Double change(long now, long before) {
        return before == 0 ? null : round((now - before) * 100.0 / before);
    }

    static double round(double d) {
        return Math.round(d * 10.0) / 10.0;
    }
}
