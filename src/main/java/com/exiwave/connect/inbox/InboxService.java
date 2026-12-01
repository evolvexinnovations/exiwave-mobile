package com.exiwave.connect.inbox;

import com.exiwave.common.api.PageResponse;
import com.exiwave.common.audit.AuditService;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.events.DomainEvents;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.connect.access.ConnectAccess;
import com.exiwave.connect.access.OrgContext;
import com.exiwave.connect.access.Permission;
import com.exiwave.connect.access.UserDirectory;
import com.exiwave.connect.domain.ConnectEnums.*;
import com.exiwave.connect.domain.ConnectNotification;
import com.exiwave.connect.domain.ConnectRepositories;
import com.exiwave.connect.domain.Conversation;
import com.exiwave.connect.domain.OrgMember;
import com.exiwave.connect.integration.SecretCipher;
import com.exiwave.connect.web.ConnectDtos.UserRef;
import com.exiwave.identity.Device;
import com.exiwave.identity.DeviceRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.data.domain.PageRequest;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;
import org.springframework.transaction.support.TransactionTemplate;

import java.sql.Timestamp;
import java.time.*;
import java.util.*;

/**
 * The team inbox on top of handed-over business chats: who owns a chat, which department it sits in, tags, private notes,
 * SLA clocks (in business hours), escalations, agent availability and the manager's view of the team.
 *
 * <p>Access: everyone with TASK_VIEW sees the inbox, but a member who is not a manager only sees chats with no department,
 * chats in one of their departments, and chats assigned to them. Managers are members with MEMBERS_MANAGE (owner, admins);
 * a department lead manages the chats in their department. Notes are team-only: they live in their own table, are never
 * part of the chat transcript and are never sent to the customer. Everything that changes a chat is written to the
 * append-only {@code connect_conversation_event} history and to the org audit log (without message or note text).
 *
 * <p>Live updates: every change publishes {@link InboxChanged}; after commit a {@code connect.inbox} frame carrying only ids
 * goes to the team's devices over the existing realtime socket, and the console refetches what it shows.
 */
@Service
public class InboxService {
    private static final Logger log = LoggerFactory.getLogger(InboxService.class);
    public static final String FRAME = "connect.inbox";
    public static final String PUSH = "connect.inbox";
    public static final List<String> VIEWS = List.of("mine", "unassigned", "waiting", "open", "escalated", "breached", "resolved", "all");
    public static final List<String> DEFAULT_DEPARTMENTS = List.of("Sales", "Support", "Billing", "Technical", "Operations");
    public static final Set<String> PRIORITIES = Set.of("LOW", "NORMAL", "HIGH", "URGENT");
    public static final Set<String> AGENT_STATUSES = Set.of("AVAILABLE", "AWAY", "OFFLINE");

    /** Something about a conversation changed; {@code kind} e.g. handoff, message, reply, assigned, closed. */
    public record InboxChanged(UUID orgId, UUID conversationId, String kind) {}

    public record Ref(UUID id, String name) {}
    public record TagView(UUID id, String name, String color) {}
    public record Sla(Instant firstDueAt, Instant resolutionDueAt, Instant firstBreachedAt, Instant resolutionBreachedAt, Instant firstResponseAt,
                      boolean firstOverdue, boolean resolutionOverdue) {}
    public record InboxItem(UUID id, UUID businessAccountId, String businessName, UserRef customer, ConversationStatus status, String endReason,
                            String priority, UserRef assignee, Ref department, List<TagView> tags, boolean waiting, Instant escalatedAt,
                            Instant startedAt, Instant handoffAt, Instant lastInboundAt, Instant lastOutboundAt, Instant endedAt, Sla sla) {}
    public record NoteView(UUID id, UserRef author, String text, Instant at) {}
    public record EventView(UUID id, UserRef actor, String kind, String detail, Instant at) {}
    public record Detail(InboxItem item, List<NoteView> notes, List<EventView> history, boolean canWork, boolean canAssignOthers) {}
    public record DepartmentView(UUID id, String name, Integer firstResponseMins, Integer resolutionMins, UserRef lead, List<UserRef> members, long open) {}
    public record Settings(String days, String startTime, String endTime, String timeZone, int firstResponseMins, int resolutionMins, boolean escalateOnBreach) {}
    public record AgentLoad(UserRef user, OrgRole role, String status, List<Ref> departments, long open, long waiting, long breached, long escalated, long resolvedToday) {}
    public record Team(List<AgentLoad> agents, long unassigned, long waiting, long breached, long escalated, long open, Map<String, Long> byDepartment) {}

    public record AssignRequest(UUID userId, String note) {}
    public record DepartmentRequest(UUID departmentId) {}
    public record PriorityRequest(String priority) {}
    public record TagsRequest(List<UUID> tagIds) {}
    public record NoteRequest(String text) {}
    public record EscalateRequest(String reason) {}
    public record StatusRequest(String status) {}
    public record DepartmentSave(String name, Integer firstResponseMins, Integer resolutionMins, UUID leadUserId, List<UUID> memberIds) {}
    public record TagSave(String name, String color) {}

    public record Filter(String view, String q, UUID agentId, UUID departmentId, UUID tagId, ConversationStatus status, Instant from, Instant to) {}

    private final NamedParameterJdbcTemplate jdbc;
    private final ConnectAccess access;
    private final ConnectRepositories.Members members;
    private final ConnectRepositories.Conversations conversations;
    private final ConnectRepositories.Notifications notifications;
    private final DeviceRepository devices;
    private final UserDirectory directory;
    private final SecretCipher cipher;
    private final AuditService audit;
    private final ApplicationEventPublisher events;
    private final TransactionTemplate tx;
    private final Clock clock;

    public InboxService(NamedParameterJdbcTemplate jdbc, ConnectAccess access, ConnectRepositories.Members members, ConnectRepositories.Conversations conversations,
                        ConnectRepositories.Notifications notifications, DeviceRepository devices, UserDirectory directory, SecretCipher cipher,
                        AuditService audit, ApplicationEventPublisher events, PlatformTransactionManager txm, Clock clock) {
        this.jdbc = jdbc; this.access = access; this.members = members; this.conversations = conversations; this.notifications = notifications;
        this.devices = devices; this.directory = directory; this.cipher = cipher; this.audit = audit; this.events = events;
        this.tx = new TransactionTemplate(txm); this.clock = clock;
    }

    // ================================================================== who may do what

    private static boolean manager(OrgContext ctx) { return ctx.can(Permission.MEMBERS_MANAGE); }

    private Set<UUID> myDepartments(OrgContext ctx) {
        return new HashSet<>(jdbc.queryForList("select d.id from connect_department d join connect_department_member m on m.department_id = d.id "
                + "where d.org_id = :o and m.user_id = :u", p("o", ctx.orgId()).addValue("u", ctx.userId()), UUID.class));
    }

    private Set<UUID> ledDepartments(OrgContext ctx) {
        return new HashSet<>(jdbc.queryForList("select id from connect_department where org_id = :o and lead_user_id = :u",
                p("o", ctx.orgId()).addValue("u", ctx.userId()), UUID.class));
    }

    private record Row(UUID id, UUID orgId, ConversationStatus status, UUID assignee, UUID department, Instant firstResponseAt, Instant handoffAt) {}

    private Row row(OrgContext ctx, UUID id, boolean lock) {
        List<Row> rs = jdbc.query("select id, org_id, status, assignee_user_id, department_id, first_response_at, handoff_at from connect_conversation "
                        + "where id = :id and org_id = :o" + (lock ? " for update" : ""), p("id", id).addValue("o", ctx.orgId()),
                (r, i) -> new Row(r.getObject(1, UUID.class), r.getObject(2, UUID.class), ConversationStatus.valueOf(r.getString(3)), r.getObject(4, UUID.class),
                        r.getObject(5, UUID.class), inst(r.getTimestamp(6)), inst(r.getTimestamp(7))));
        if (rs.isEmpty()) throw ApiException.notFound("Conversation");
        Row r = rs.get(0);
        if (!canSee(ctx, r.department(), r.assignee())) throw ApiException.notFound("Conversation");   // hidden, not "forbidden": no existence leak
        return r;
    }

    private boolean canSee(OrgContext ctx, UUID department, UUID assignee) {
        if (manager(ctx) || department == null || ctx.userId().equals(assignee)) return true;
        return myDepartments(ctx).contains(department) || ledDepartments(ctx).contains(department);
    }

    private boolean leads(OrgContext ctx, UUID department) { return department != null && ledDepartments(ctx).contains(department); }

    /** Departments this member may see chats of; {@code null} means all (managers). */
    public Set<UUID> visibleDepartments(OrgContext ctx) {
        if (manager(ctx)) return null;
        Set<UUID> s = myDepartments(ctx);
        s.addAll(ledDepartments(ctx));
        return s;
    }

    /** Used by the existing conversation endpoints so department access applies there too. */
    public void requireVisible(OrgContext ctx, UUID conversationId) { row(ctx, conversationId, false); }

    /**
     * Called before a team member answers the customer: a chat that is assigned to someone else can only be answered by
     * its owner or a manager (two people answering the same customer at once is the classic inbox mistake).
     */
    public void requireCanAnswer(OrgContext ctx, UUID conversationId) {
        Row r = row(ctx, conversationId, false);
        if (r.assignee() != null && !r.assignee().equals(ctx.userId()) && !manager(ctx) && !leads(ctx, r.department()))
            throw ApiException.conflict("This chat is assigned to " + name(r.assignee()) + ". Ask them or a manager to reassign it to you first.");
    }

    /** A team member just wrote to the customer: the first-response clock stops; the chat is no longer waiting. */
    public void onStaffReply(OrgContext ctx, UUID conversationId, Instant now) {
        int n = jdbc.update("update connect_conversation set first_response_at = :now, "
                + "sla_first_breached_at = case when sla_first_breached_at is null and sla_first_due_at < :now then :now else sla_first_breached_at end, "
                + "assignee_user_id = coalesce(assignee_user_id, :u) where id = :id and first_response_at is null",
                p("now", ts(now)).addValue("u", ctx.userId()).addValue("id", conversationId));
        if (n > 0) event(conversationId, ctx.orgId(), ctx.userId(), "FIRST_RESPONSE", null, now);
        changed(ctx.orgId(), conversationId, "reply");
    }

    public void onClosed(OrgContext ctx, UUID conversationId, Instant now) {
        event(conversationId, ctx.orgId(), ctx.userId(), "RESOLVED", null, now);
        changed(ctx.orgId(), conversationId, "closed");
    }

    // ================================================================== inbox list

    @Transactional(readOnly = true)
    public PageResponse<InboxItem> list(AuthenticatedUser me, UUID orgId, Filter f, int page, int size) {
        OrgContext ctx = access.require(me, orgId, Permission.TASK_VIEW);
        MapSqlParameterSource ps = p("o", ctx.orgId()).addValue("me", ctx.userId()).addValue("now", ts(clock.instant()));
        String where = where(ctx, f, ps);
        int sz = Math.min(Math.max(size, 1), 100), pg = Math.max(page, 0);
        long total = Optional.ofNullable(jdbc.queryForObject("select count(*) from connect_conversation c join app_user u on u.id = c.customer_user_id where " + where, ps, Long.class)).orElse(0L);
        ps.addValue("lim", sz).addValue("off", (long) pg * sz);
        String order = "resolved".equals(f.view()) ? "c.ended_at desc nulls last" : "breached".equals(f.view()) || "waiting".equals(f.view())
                ? "coalesce(c.sla_first_due_at, c.sla_resolution_due_at) asc nulls last, c.last_inbound_at asc" : "c.last_inbound_at desc";
        List<InboxItem> items = items(jdbc.queryForList("select c.*, u.display_name as customer_name from connect_conversation c join app_user u on u.id = c.customer_user_id where "
                + where + " order by " + order + " limit :lim offset :off", ps));
        int pages = (int) ((total + sz - 1) / sz);
        return new PageResponse<>(items, pg, sz, total, pages, pg + 1 < pages);
    }

    private String where(OrgContext ctx, Filter f, MapSqlParameterSource ps) {
        List<String> w = new ArrayList<>();
        w.add("c.org_id = :o");
        String open = "c.status = 'HANDOFF'";
        String view = f.view() == null ? "open" : f.view();
        switch (view) {
            case "mine" -> { w.add(open); w.add("c.assignee_user_id = :me"); }
            case "unassigned" -> { w.add(open); w.add("c.assignee_user_id is null"); }
            case "waiting" -> { w.add(open); w.add("(c.first_response_at is null or c.last_outbound_at is null or c.last_inbound_at > c.last_outbound_at)"); }
            case "open" -> w.add(open);
            case "escalated" -> { w.add(open); w.add("c.escalated_at is not null"); }
            case "breached" -> { w.add(open); w.add("(c.sla_first_breached_at is not null or c.sla_resolution_breached_at is not null "
                    + "or (c.first_response_at is null and c.sla_first_due_at < :now) or c.sla_resolution_due_at < :now)"); }
            case "resolved" -> { w.add("c.status not in ('ACTIVE','HANDOFF')"); w.add("c.handoff_at is not null"); }
            case "all" -> { }
            default -> throw ApiException.badRequest("Unknown view: " + view);
        }
        if (!manager(ctx)) {
            w.add("(c.department_id is null or c.assignee_user_id = :me or c.department_id in (select department_id from connect_department_member where user_id = :me) "
                    + "or c.department_id in (select id from connect_department where lead_user_id = :me))");
        }
        if (f.q() != null && !f.q().isBlank()) {
            String q = f.q().trim();
            String digits = q.replaceAll("[^0-9]", "");
            ps.addValue("q", "%" + q.toLowerCase(Locale.ROOT).replace("%", "\\%").replace("_", "\\_") + "%");
            if (digits.length() >= 4) { ps.addValue("qd", "%" + digits + "%"); w.add("(lower(u.display_name) like :q or u.phone_e164 like :qd)"); }
            else w.add("lower(u.display_name) like :q");
        }
        if (f.agentId() != null) { ps.addValue("agent", f.agentId()); w.add("c.assignee_user_id = :agent"); }
        if (f.departmentId() != null) { ps.addValue("dept", f.departmentId()); w.add("c.department_id = :dept"); }
        if (f.tagId() != null) { ps.addValue("tag", f.tagId()); w.add("exists (select 1 from connect_conversation_tag t where t.conversation_id = c.id and t.tag_id = :tag)"); }
        if (f.status() != null) { ps.addValue("st", f.status().name()); w.add("c.status = :st"); }
        if (f.from() != null) { ps.addValue("from", ts(f.from())); w.add("c.started_at >= :from"); }
        if (f.to() != null) { ps.addValue("to", ts(f.to())); w.add("c.started_at < :to"); }
        return String.join(" and ", w);
    }

    @Transactional(readOnly = true)
    public Map<String, Long> counts(AuthenticatedUser me, UUID orgId) {
        OrgContext ctx = access.require(me, orgId, Permission.TASK_VIEW);
        Map<String, Long> out = new LinkedHashMap<>();
        for (String v : VIEWS) {
            if ("all".equals(v) || "resolved".equals(v)) continue;
            MapSqlParameterSource ps = p("o", ctx.orgId()).addValue("me", ctx.userId()).addValue("now", ts(clock.instant()));
            String where = where(ctx, new Filter(v, null, null, null, null, null, null, null), ps);
            out.put(v, Optional.ofNullable(jdbc.queryForObject("select count(*) from connect_conversation c join app_user u on u.id = c.customer_user_id where " + where, ps, Long.class)).orElse(0L));
        }
        return out;
    }

    private List<InboxItem> items(List<Map<String, Object>> rows) {
        if (rows.isEmpty()) return List.of();
        List<UUID> ids = rows.stream().map(r -> (UUID) r.get("id")).toList();
        Map<UUID, List<TagView>> tags = new HashMap<>();
        jdbc.query("select ct.conversation_id, t.id, t.name, t.color from connect_conversation_tag ct join connect_tag t on t.id = ct.tag_id "
                + "where ct.conversation_id in (:ids) order by t.name", p("ids", ids), rs -> {
            tags.computeIfAbsent(rs.getObject(1, UUID.class), k -> new ArrayList<>()).add(new TagView(rs.getObject(2, UUID.class), rs.getString(3), rs.getString(4)));
        });
        Map<UUID, String> depts = new HashMap<>();
        List<UUID> dIds = rows.stream().map(r -> (UUID) r.get("department_id")).filter(Objects::nonNull).distinct().toList();
        if (!dIds.isEmpty()) jdbc.query("select id, name from connect_department where id in (:ids)", p("ids", dIds), rs -> { depts.put(rs.getObject(1, UUID.class), rs.getString(2)); });
        Map<UUID, String> biz = new HashMap<>();
        List<UUID> bIds = rows.stream().map(r -> (UUID) r.get("business_account_id")).distinct().toList();
        jdbc.query("select id, display_name from business_account where id in (:ids)", p("ids", bIds), rs -> { biz.put(rs.getObject(1, UUID.class), rs.getString(2)); });
        Map<UUID, UserRef> staff = directory.refs(rows.stream().map(r -> (UUID) r.get("assignee_user_id")).filter(Objects::nonNull).distinct().toList());
        Instant now = clock.instant();
        List<InboxItem> out = new ArrayList<>();
        for (Map<String, Object> r : rows) {
            UUID id = (UUID) r.get("id");
            UUID a = (UUID) r.get("assignee_user_id");
            UUID d = (UUID) r.get("department_id");
            ConversationStatus st = ConversationStatus.valueOf((String) r.get("status"));
            Instant firstDue = inst(r.get("sla_first_due_at")), resDue = inst(r.get("sla_resolution_due_at")), firstAt = inst(r.get("first_response_at"));
            Instant lastIn = inst(r.get("last_inbound_at")), lastOut = inst(r.get("last_outbound_at"));
            boolean open = st == ConversationStatus.HANDOFF;
            Sla sla = new Sla(firstDue, resDue, inst(r.get("sla_first_breached_at")), inst(r.get("sla_resolution_breached_at")), firstAt,
                    open && firstAt == null && firstDue != null && now.isAfter(firstDue), open && resDue != null && now.isAfter(resDue));
            boolean waiting = open && (firstAt == null || lastOut == null || (lastIn != null && lastIn.isAfter(lastOut)));
            out.add(new InboxItem(id, (UUID) r.get("business_account_id"), biz.get((UUID) r.get("business_account_id")),
                    new UserRef((UUID) r.get("customer_user_id"), (String) r.get("customer_name"), null), st, (String) r.get("end_reason"),
                    (String) r.get("priority"), a == null ? null : staff.getOrDefault(a, new UserRef(a, null, null)), d == null ? null : new Ref(d, depts.get(d)),
                    tags.getOrDefault(id, List.of()), waiting, inst(r.get("escalated_at")), inst(r.get("started_at")), inst(r.get("handoff_at")),
                    lastIn, lastOut, inst(r.get("ended_at")), sla));
        }
        return out;
    }

    // ================================================================== one conversation

    @Transactional(readOnly = true)
    public Detail detail(AuthenticatedUser me, UUID orgId, UUID id) {
        OrgContext ctx = access.require(me, orgId, Permission.TASK_VIEW);
        Row r = row(ctx, id, false);
        return detail(ctx, r);
    }

    private Detail detail(OrgContext ctx, Row r) {
        InboxItem item = items(jdbc.queryForList("select c.*, u.display_name as customer_name from connect_conversation c join app_user u on u.id = c.customer_user_id where c.id = :id",
                p("id", r.id()))).get(0);
        List<Map<String, Object>> noteRows = jdbc.queryForList("select id, author_user_id, body_enc, created_at from connect_conversation_note where conversation_id = :id order by created_at",
                p("id", r.id()));
        List<Map<String, Object>> evRows = jdbc.queryForList("select id, actor_user_id, kind, detail, created_at from connect_conversation_event where conversation_id = :id order by created_at desc limit 200",
                p("id", r.id()));
        Set<UUID> people = new HashSet<>();
        noteRows.forEach(n -> people.add((UUID) n.get("author_user_id")));
        evRows.forEach(e -> { if (e.get("actor_user_id") != null) people.add((UUID) e.get("actor_user_id")); });
        Map<UUID, UserRef> refs = directory.refs(people);
        List<NoteView> notes = new ArrayList<>();
        for (Map<String, Object> n : noteRows) {
            String text;
            try { text = cipher.decrypt((String) n.get("body_enc")); } catch (RuntimeException e) { text = "[unreadable]"; }
            UUID au = (UUID) n.get("author_user_id");
            notes.add(new NoteView((UUID) n.get("id"), refs.getOrDefault(au, new UserRef(au, null, null)), text, inst(n.get("created_at"))));
        }
        List<EventView> history = evRows.stream().map(e -> {
            UUID au = (UUID) e.get("actor_user_id");
            return new EventView((UUID) e.get("id"), au == null ? null : refs.getOrDefault(au, new UserRef(au, null, null)), (String) e.get("kind"), (String) e.get("detail"), inst(e.get("created_at")));
        }).toList();
        boolean canWork = ctx.can(Permission.TASK_MANAGE);
        boolean canAssignOthers = canWork && (manager(ctx) || leads(ctx, r.department()));
        return new Detail(item, notes, history, canWork, canAssignOthers);
    }

    // ================================================================== actions

    /**
     * Assign, reassign or unassign ({@code userId} null). Managers and the department's lead can assign anyone; other team
     * members can take an unassigned chat for themselves or release their own. The new owner must be an active member who
     * can work on chats, and — when the chat sits in a department — a member of that department.
     */
    @Transactional
    public Detail assign(AuthenticatedUser me, UUID orgId, UUID id, AssignRequest req) {
        OrgContext ctx = access.require(me, orgId, Permission.TASK_MANAGE);
        Row r = row(ctx, id, true);
        if (r.status() != ConversationStatus.HANDOFF) throw ApiException.invalidState("Only chats your team is handling can be assigned.");
        UUID to = req == null ? null : req.userId();
        boolean boss = manager(ctx) || leads(ctx, r.department());
        if (!boss) {
            boolean takeFree = to != null && to.equals(ctx.userId()) && r.assignee() == null;
            boolean releaseOwn = to == null && ctx.userId().equals(r.assignee());
            if (!takeFree && !releaseOwn)
                throw ApiException.forbidden(r.assignee() != null && !r.assignee().equals(ctx.userId())
                        ? "This chat is assigned to " + name(r.assignee()) + ". Only a manager or the department lead can reassign it."
                        : "Only managers and department leads can assign chats to other people.");
        }
        if (Objects.equals(to, r.assignee())) return detail(ctx, r);
        if (to != null) requireAssignable(ctx.orgId(), to, r.department());
        Instant now = clock.instant();
        jdbc.update("update connect_conversation set assignee_user_id = :a where id = :id", p("a", to).addValue("id", id));
        String detail = to == null ? "Unassigned " + name(r.assignee()) : (r.assignee() == null ? "Assigned to " + name(to) : "Reassigned from " + name(r.assignee()) + " to " + name(to));
        if (req != null && req.note() != null && !req.note().isBlank()) detail = cut(detail + " — " + req.note().trim(), 300);
        event(id, ctx.orgId(), ctx.userId(), to == null ? "UNASSIGNED" : r.assignee() == null ? "ASSIGNED" : "REASSIGNED", detail, now);
        audit.recordOrg(ctx.orgId(), me.userId(), me.deviceId(), "CONVERSATION_ASSIGNED", "conversation", id.toString(), "SUCCESS",
                to == null ? "unassigned" : "to " + to);
        if (to != null && !to.equals(ctx.userId())) alert(ctx.orgId(), to, id, "A chat was assigned to you", name(ctx.userId()) + " assigned a customer chat to you.", "assigned");
        changed(ctx.orgId(), id, "assigned");
        return detail(ctx, row(ctx, id, false));
    }

    private void requireAssignable(UUID orgId, UUID userId, UUID department) {
        OrgMember m = members.findByOrgIdAndUserId(orgId, userId).orElseThrow(() -> ApiException.badRequest("That person isn't a member of this organization."));
        if (m.getStatus() != MemberStatus.ACTIVE) throw ApiException.badRequest("That person's membership isn't active.");
        if (!Permission.of(m.getRole()).contains(Permission.TASK_MANAGE)) throw ApiException.badRequest("That person's role can't answer customer chats.");
        if (department != null && !Permission.of(m.getRole()).contains(Permission.MEMBERS_MANAGE)) {
            Boolean in = jdbc.queryForObject("select exists (select 1 from connect_department_member where department_id = :d and user_id = :u) "
                    + "or exists (select 1 from connect_department where id = :d and lead_user_id = :u)", p("d", department).addValue("u", userId), Boolean.class);
            if (!Boolean.TRUE.equals(in)) throw ApiException.badRequest(name(userId) + " isn't in this chat's department. Add them to the department or move the chat first.");
        }
    }

    /** Moves the chat to a department (or none). Its SLA targets follow the department; an owner outside it is released. */
    @Transactional
    public Detail department(AuthenticatedUser me, UUID orgId, UUID id, DepartmentRequest req) {
        OrgContext ctx = access.require(me, orgId, Permission.TASK_MANAGE);
        Row r = row(ctx, id, true);
        if (r.status() != ConversationStatus.HANDOFF) throw ApiException.invalidState("Only chats your team is handling can be moved.");
        UUID to = req == null ? null : req.departmentId();
        boolean boss = manager(ctx) || leads(ctx, r.department());
        if (!boss && r.assignee() != null && !r.assignee().equals(ctx.userId()))
            throw ApiException.forbidden("This chat is assigned to " + name(r.assignee()) + ". Only they, a manager or the department lead can move it.");
        String toName = null;
        if (to != null) {
            List<String> n = jdbc.queryForList("select name from connect_department where id = :d and org_id = :o", p("d", to).addValue("o", ctx.orgId()), String.class);
            if (n.isEmpty()) throw ApiException.badRequest("Choose one of your departments.");
            toName = n.get(0);
        }
        if (Objects.equals(to, r.department())) return detail(ctx, r);
        Instant now = clock.instant();
        UUID assignee = r.assignee();
        if (assignee != null && to != null) {
            try { requireAssignable(ctx.orgId(), assignee, to); } catch (ApiException e) { assignee = null; }
        }
        jdbc.update("update connect_conversation set department_id = :d, assignee_user_id = :a where id = :id", p("d", to).addValue("a", assignee).addValue("id", id));
        event(id, ctx.orgId(), ctx.userId(), "DEPARTMENT", to == null ? "Removed from its department" : "Moved to " + toName, now);
        if (!Objects.equals(assignee, r.assignee())) event(id, ctx.orgId(), ctx.userId(), "UNASSIGNED", "Unassigned " + name(r.assignee()) + " (not in " + toName + ")", now);
        audit.recordOrg(ctx.orgId(), me.userId(), me.deviceId(), "CONVERSATION_DEPARTMENT", "conversation", id.toString(), "SUCCESS", String.valueOf(to));
        startSla(id, true);
        changed(ctx.orgId(), id, "department");
        return detail(ctx, row(ctx, id, false));
    }

    @Transactional
    public Detail priority(AuthenticatedUser me, UUID orgId, UUID id, PriorityRequest req) {
        OrgContext ctx = access.require(me, orgId, Permission.TASK_MANAGE);
        Row r = row(ctx, id, true);
        String pr = req == null || req.priority() == null ? "" : req.priority().trim().toUpperCase(Locale.ROOT);
        if (!PRIORITIES.contains(pr)) throw ApiException.badRequest("Priority is LOW, NORMAL, HIGH or URGENT.");
        jdbc.update("update connect_conversation set priority = :p where id = :id", p("p", pr).addValue("id", id));
        event(id, ctx.orgId(), ctx.userId(), "PRIORITY", "Priority " + pr, clock.instant());
        changed(ctx.orgId(), id, "priority");
        return detail(ctx, r);
    }

    /** Replaces the chat's tags with {@code tagIds} (adds and removes in one go). */
    @Transactional
    public Detail tags(AuthenticatedUser me, UUID orgId, UUID id, TagsRequest req) {
        OrgContext ctx = access.require(me, orgId, Permission.TASK_MANAGE);
        Row r = row(ctx, id, true);
        Set<UUID> want = new LinkedHashSet<>(req == null || req.tagIds() == null ? List.of() : req.tagIds());
        if (want.size() > 20) throw ApiException.badRequest("A chat can have at most 20 tags.");
        Map<UUID, String> valid = new HashMap<>();
        if (!want.isEmpty()) jdbc.query("select id, name from connect_tag where org_id = :o and id in (:ids)", p("o", ctx.orgId()).addValue("ids", want),
                rs -> { valid.put(rs.getObject(1, UUID.class), rs.getString(2)); });
        if (valid.size() != want.size()) throw ApiException.badRequest("Choose tags that belong to this organization.");
        Map<UUID, String> have = new HashMap<>();
        jdbc.query("select t.id, t.name from connect_conversation_tag ct join connect_tag t on t.id = ct.tag_id where ct.conversation_id = :id", p("id", id),
                rs -> { have.put(rs.getObject(1, UUID.class), rs.getString(2)); });
        Instant now = clock.instant();
        List<String> added = new ArrayList<>(), removed = new ArrayList<>();
        for (UUID t : want) if (!have.containsKey(t)) {
            jdbc.update("insert into connect_conversation_tag (conversation_id, tag_id, added_by, added_at) values (:c, :t, :u, :now) on conflict do nothing",
                    p("c", id).addValue("t", t).addValue("u", ctx.userId()).addValue("now", ts(now)));
            added.add(valid.get(t));
        }
        for (UUID t : have.keySet()) if (!want.contains(t)) {
            jdbc.update("delete from connect_conversation_tag where conversation_id = :c and tag_id = :t", p("c", id).addValue("t", t));
            removed.add(have.get(t));
        }
        if (!added.isEmpty() || !removed.isEmpty()) {
            String d = (added.isEmpty() ? "" : "Added " + String.join(", ", added)) + (added.isEmpty() || removed.isEmpty() ? "" : "; ") + (removed.isEmpty() ? "" : "Removed " + String.join(", ", removed));
            event(id, ctx.orgId(), ctx.userId(), "TAGS", cut(d, 300), now);
            changed(ctx.orgId(), id, "tags");
        }
        return detail(ctx, r);
    }

    /** A private note for the team. Never sent to the customer, never part of the transcript; cannot be edited or deleted. */
    @Transactional
    public Detail note(AuthenticatedUser me, UUID orgId, UUID id, NoteRequest req) {
        OrgContext ctx = access.require(me, orgId, Permission.TASK_MANAGE);
        Row r = row(ctx, id, false);
        String text = req == null || req.text() == null ? "" : req.text().trim();
        if (text.isEmpty()) throw ApiException.badRequest("Write the note first.");
        if (text.length() > 4000) throw ApiException.badRequest("Notes can be up to 4000 characters.");
        Instant now = clock.instant();
        UUID noteId = UUID.randomUUID();
        jdbc.update("insert into connect_conversation_note (id, conversation_id, org_id, author_user_id, body_enc, created_at) values (:id, :c, :o, :u, :b, :now)",
                p("id", noteId).addValue("c", id).addValue("o", ctx.orgId()).addValue("u", ctx.userId()).addValue("b", cipher.encrypt(text)).addValue("now", ts(now)));
        event(id, ctx.orgId(), ctx.userId(), "NOTE", "Added a private note", now);
        audit.recordOrg(ctx.orgId(), me.userId(), me.deviceId(), "CONVERSATION_NOTE_ADDED", "conversation", id.toString(), "SUCCESS", noteId.toString());
        changed(ctx.orgId(), id, "note");
        return detail(ctx, r);
    }

    @Transactional
    public Detail escalate(AuthenticatedUser me, UUID orgId, UUID id, EscalateRequest req) {
        OrgContext ctx = access.require(me, orgId, Permission.TASK_MANAGE);
        Row r = row(ctx, id, true);
        if (r.status() != ConversationStatus.HANDOFF) throw ApiException.invalidState("Only chats your team is handling can be escalated.");
        String reason = req == null || req.reason() == null ? "" : req.reason().trim();
        if (reason.isEmpty()) throw ApiException.badRequest("Say why it needs a manager.");
        Instant now = clock.instant();
        int n = jdbc.update("update connect_conversation set escalated_at = :now, priority = case when priority in ('LOW','NORMAL') then 'HIGH' else priority end "
                + "where id = :id and escalated_at is null", p("now", ts(now)).addValue("id", id));
        if (n == 0) throw ApiException.conflict("This chat is already escalated.");
        event(id, ctx.orgId(), ctx.userId(), "ESCALATED", cut(reason, 300), now);
        audit.recordOrg(ctx.orgId(), me.userId(), me.deviceId(), "CONVERSATION_ESCALATED", "conversation", id.toString(), "SUCCESS", null);
        for (UUID boss : bosses(ctx.orgId(), r.department())) if (!boss.equals(ctx.userId()))
            alert(ctx.orgId(), boss, id, "Chat escalated", name(ctx.userId()) + " escalated a customer chat: " + cut(reason, 140), "escalated");
        changed(ctx.orgId(), id, "escalated");
        return detail(ctx, row(ctx, id, false));
    }

    @Transactional
    public Detail deescalate(AuthenticatedUser me, UUID orgId, UUID id) {
        OrgContext ctx = access.require(me, orgId, Permission.TASK_MANAGE);
        Row r = row(ctx, id, true);
        if (!manager(ctx) && !leads(ctx, r.department())) throw ApiException.forbidden("Only a manager or the department lead can clear an escalation.");
        int n = jdbc.update("update connect_conversation set escalated_at = null where id = :id and escalated_at is not null", p("id", id));
        if (n > 0) { event(id, ctx.orgId(), ctx.userId(), "DEESCALATED", "Escalation cleared", clock.instant()); changed(ctx.orgId(), id, "escalated"); }
        return detail(ctx, r);
    }

    // ================================================================== agent availability + team

    @Transactional
    public String setStatus(AuthenticatedUser me, UUID orgId, StatusRequest req) {
        OrgContext ctx = access.require(me, orgId, Permission.TASK_VIEW);
        String s = req == null || req.status() == null ? "" : req.status().trim().toUpperCase(Locale.ROOT);
        if (!AGENT_STATUSES.contains(s)) throw ApiException.badRequest("Status is AVAILABLE, AWAY or OFFLINE.");
        jdbc.update("insert into connect_agent_status (org_id, user_id, status, updated_at) values (:o, :u, :s, :now) "
                + "on conflict (org_id, user_id) do update set status = excluded.status, updated_at = excluded.updated_at",
                p("o", ctx.orgId()).addValue("u", ctx.userId()).addValue("s", s).addValue("now", ts(clock.instant())));
        changed(ctx.orgId(), null, "availability");
        return s;
    }

    @Transactional(readOnly = true)
    public String myStatus(AuthenticatedUser me, UUID orgId) {
        OrgContext ctx = access.require(me, orgId, Permission.TASK_VIEW);
        List<String> s = jdbc.queryForList("select status from connect_agent_status where org_id = :o and user_id = :u", p("o", ctx.orgId()).addValue("u", ctx.userId()), String.class);
        return s.isEmpty() ? "OFFLINE" : s.get(0);
    }

    /** Manager workspace: each agent's load and availability, plus what is unassigned, waiting, breached and escalated. */
    @Transactional(readOnly = true)
    public Team team(AuthenticatedUser me, UUID orgId) {
        OrgContext ctx = access.require(me, orgId, Permission.TASK_VIEW);
        Set<UUID> led = ledDepartments(ctx);
        if (!manager(ctx) && led.isEmpty()) throw ApiException.forbidden("Only managers and department leads can see the team's workload.");
        MapSqlParameterSource ps = p("o", ctx.orgId()).addValue("now", ts(clock.instant())).addValue("today", ts(LocalDate.now(clock).atStartOfDay(ZoneOffset.UTC).toInstant()));
        String scope = manager(ctx) ? "" : " and c.department_id in (:led)";
        if (!manager(ctx)) ps.addValue("led", led);
        Map<UUID, long[]> load = new HashMap<>();
        jdbc.query("select c.assignee_user_id, count(*) filter (where c.status = 'HANDOFF'), "
                + "count(*) filter (where c.status = 'HANDOFF' and (c.first_response_at is null or c.last_outbound_at is null or c.last_inbound_at > c.last_outbound_at)), "
                + "count(*) filter (where c.status = 'HANDOFF' and (c.sla_first_breached_at is not null or c.sla_resolution_breached_at is not null)), "
                + "count(*) filter (where c.status = 'HANDOFF' and c.escalated_at is not null), "
                + "count(*) filter (where c.status not in ('ACTIVE','HANDOFF') and c.ended_at >= :today) "
                + "from connect_conversation c where c.org_id = :o and c.assignee_user_id is not null and (c.status = 'HANDOFF' or c.ended_at >= :today)" + scope
                + " group by c.assignee_user_id", ps, rs -> {
            load.put(rs.getObject(1, UUID.class), new long[]{rs.getLong(2), rs.getLong(3), rs.getLong(4), rs.getLong(5), rs.getLong(6)});
        });
        Map<UUID, String> status = new HashMap<>();
        jdbc.query("select user_id, status from connect_agent_status where org_id = :o", ps, rs -> { status.put(rs.getObject(1, UUID.class), rs.getString(2)); });
        Map<UUID, List<Ref>> deptOf = new HashMap<>();
        jdbc.query("select m.user_id, d.id, d.name from connect_department_member m join connect_department d on d.id = m.department_id where d.org_id = :o order by d.name", ps,
                rs -> { deptOf.computeIfAbsent(rs.getObject(1, UUID.class), k -> new ArrayList<>()).add(new Ref(rs.getObject(2, UUID.class), rs.getString(3))); });
        List<OrgMember> team = members.findByOrgIdAndStatusOrderByCreatedAt(ctx.orgId(), MemberStatus.ACTIVE, PageRequest.of(0, 500)).stream()
                .filter(m -> Permission.of(m.getRole()).contains(Permission.TASK_MANAGE))
                .filter(m -> manager(ctx) || deptOf.getOrDefault(m.getUserId(), List.of()).stream().anyMatch(d -> led.contains(d.id())))
                .toList();
        Map<UUID, UserRef> refs = directory.refs(team.stream().map(OrgMember::getUserId).toList());
        List<AgentLoad> agents = team.stream().map(m -> {
            long[] l = load.getOrDefault(m.getUserId(), new long[5]);
            return new AgentLoad(refs.getOrDefault(m.getUserId(), new UserRef(m.getUserId(), null, null)), m.getRole(), status.getOrDefault(m.getUserId(), "OFFLINE"),
                    deptOf.getOrDefault(m.getUserId(), List.of()), l[0], l[1], l[2], l[3], l[4]);
        }).sorted(Comparator.comparingLong(AgentLoad::open).reversed()).toList();
        Map<String, Object> tot = jdbc.queryForMap("select count(*) filter (where c.assignee_user_id is null) as unassigned, "
                + "count(*) filter (where c.first_response_at is null or c.last_outbound_at is null or c.last_inbound_at > c.last_outbound_at) as waiting, "
                + "count(*) filter (where c.sla_first_breached_at is not null or c.sla_resolution_breached_at is not null) as breached, "
                + "count(*) filter (where c.escalated_at is not null) as escalated, count(*) as open "
                + "from connect_conversation c where c.org_id = :o and c.status = 'HANDOFF'" + scope, ps);
        Map<String, Long> byDept = new LinkedHashMap<>();
        jdbc.query("select coalesce(d.name, 'No department'), count(*) from connect_conversation c left join connect_department d on d.id = c.department_id "
                + "where c.org_id = :o and c.status = 'HANDOFF'" + scope + " group by 1 order by 2 desc", ps, rs -> { byDept.put(rs.getString(1), rs.getLong(2)); });
        return new Team(agents, num(tot.get("unassigned")), num(tot.get("waiting")), num(tot.get("breached")), num(tot.get("escalated")), num(tot.get("open")), byDept);
    }

    // ================================================================== departments, tags, settings (admins)

    @Transactional
    public List<DepartmentView> departments(AuthenticatedUser me, UUID orgId) {
        OrgContext ctx = access.require(me, orgId, Permission.TASK_VIEW);
        List<Map<String, Object>> rows = jdbc.queryForList("select d.*, (select count(*) from connect_conversation c where c.department_id = d.id and c.status = 'HANDOFF') as open "
                + "from connect_department d where d.org_id = :o order by d.name", p("o", ctx.orgId()));
        Map<UUID, List<UUID>> mem = new HashMap<>();
        jdbc.query("select m.department_id, m.user_id from connect_department_member m join connect_department d on d.id = m.department_id where d.org_id = :o",
                p("o", ctx.orgId()), rs -> { mem.computeIfAbsent(rs.getObject(1, UUID.class), k -> new ArrayList<>()).add(rs.getObject(2, UUID.class)); });
        Set<UUID> people = new HashSet<>();
        mem.values().forEach(people::addAll);
        rows.forEach(r -> { if (r.get("lead_user_id") != null) people.add((UUID) r.get("lead_user_id")); });
        Map<UUID, UserRef> refs = directory.refs(people);
        return rows.stream().map(r -> {
            UUID id = (UUID) r.get("id");
            UUID lead = (UUID) r.get("lead_user_id");
            return new DepartmentView(id, (String) r.get("name"), (Integer) r.get("first_response_mins"), (Integer) r.get("resolution_mins"),
                    lead == null ? null : refs.getOrDefault(lead, new UserRef(lead, null, null)),
                    mem.getOrDefault(id, List.of()).stream().map(u -> refs.getOrDefault(u, new UserRef(u, null, null))).toList(), num(r.get("open")));
        }).toList();
    }

    /** Adds Sales, Support, Billing, Technical and Operations (skipping any that already exist). */
    @Transactional
    public List<DepartmentView> seedDepartments(AuthenticatedUser me, UUID orgId) {
        OrgContext ctx = access.require(me, orgId, Permission.MEMBERS_MANAGE);
        for (String n : DEFAULT_DEPARTMENTS)
            jdbc.update("insert into connect_department (id, org_id, name, created_at) values (:id, :o, :n, :now) on conflict do nothing",
                    p("id", UUID.randomUUID()).addValue("o", ctx.orgId()).addValue("n", n).addValue("now", ts(clock.instant())));
        audit.recordOrg(ctx.orgId(), me.userId(), me.deviceId(), "INBOX_DEPARTMENTS_SEEDED", "org", ctx.orgId().toString(), "SUCCESS", null);
        return departments(me, orgId);
    }

    @Transactional
    public List<DepartmentView> saveDepartment(AuthenticatedUser me, UUID orgId, UUID id, DepartmentSave req) {
        OrgContext ctx = access.require(me, orgId, Permission.MEMBERS_MANAGE);
        String name = req == null || req.name() == null ? "" : req.name().trim();
        if (name.isEmpty() || name.length() > 60) throw ApiException.badRequest("A department needs a name (up to 60 characters).");
        Integer fr = minutes(req.firstResponseMins(), "First response"), rs = minutes(req.resolutionMins(), "Resolution");
        Set<UUID> memberIds = new LinkedHashSet<>(req.memberIds() == null ? List.of() : req.memberIds());
        if (req.leadUserId() != null) memberIds.add(req.leadUserId());
        for (UUID u : memberIds) requireActiveAgent(ctx.orgId(), u);
        Instant now = clock.instant();
        UUID deptId = id;
        try {
            if (id == null) {
                deptId = UUID.randomUUID();
                jdbc.update("insert into connect_department (id, org_id, name, first_response_mins, resolution_mins, lead_user_id, created_at) values (:id, :o, :n, :fr, :rs, :l, :now)",
                        p("id", deptId).addValue("o", ctx.orgId()).addValue("n", name).addValue("fr", fr).addValue("rs", rs).addValue("l", req.leadUserId()).addValue("now", ts(now)));
            } else {
                int n = jdbc.update("update connect_department set name = :n, first_response_mins = :fr, resolution_mins = :rs, lead_user_id = :l where id = :id and org_id = :o",
                        p("id", id).addValue("o", ctx.orgId()).addValue("n", name).addValue("fr", fr).addValue("rs", rs).addValue("l", req.leadUserId()));
                if (n == 0) throw ApiException.notFound("Department");
            }
        } catch (DuplicateKeyException e) {
            throw ApiException.conflict("There's already a department called " + name + ".");
        }
        jdbc.update("delete from connect_department_member where department_id = :d", p("d", deptId));
        for (UUID u : memberIds) jdbc.update("insert into connect_department_member (department_id, user_id) values (:d, :u)", p("d", deptId).addValue("u", u));
        audit.recordOrg(ctx.orgId(), me.userId(), me.deviceId(), id == null ? "INBOX_DEPARTMENT_CREATED" : "INBOX_DEPARTMENT_UPDATED", "department", deptId.toString(), "SUCCESS", name);
        changed(ctx.orgId(), null, "departments");
        return departments(me, orgId);
    }

    @Transactional
    public List<DepartmentView> deleteDepartment(AuthenticatedUser me, UUID orgId, UUID id) {
        OrgContext ctx = access.require(me, orgId, Permission.MEMBERS_MANAGE);
        int n = jdbc.update("delete from connect_department where id = :id and org_id = :o", p("id", id).addValue("o", ctx.orgId()));
        if (n == 0) throw ApiException.notFound("Department");
        audit.recordOrg(ctx.orgId(), me.userId(), me.deviceId(), "INBOX_DEPARTMENT_DELETED", "department", id.toString(), "SUCCESS", null);
        changed(ctx.orgId(), null, "departments");
        return departments(me, orgId);   // its chats keep running with no department (ON DELETE SET NULL)
    }

    private void requireActiveAgent(UUID orgId, UUID userId) {
        OrgMember m = members.findByOrgIdAndUserId(orgId, userId).filter(x -> x.getStatus() == MemberStatus.ACTIVE)
                .orElseThrow(() -> ApiException.badRequest("Department members must be active members of this organization."));
        if (!Permission.of(m.getRole()).contains(Permission.TASK_MANAGE)) throw ApiException.badRequest(name(userId) + "'s role can't answer customer chats.");
    }

    @Transactional(readOnly = true)
    public List<TagView> tagList(AuthenticatedUser me, UUID orgId) {
        OrgContext ctx = access.require(me, orgId, Permission.TASK_VIEW);
        return jdbc.query("select id, name, color from connect_tag where org_id = :o order by lower(name)", p("o", ctx.orgId()),
                (r, i) -> new TagView(r.getObject(1, UUID.class), r.getString(2), r.getString(3)));
    }

    private static final Set<String> COLORS = Set.of("blue", "green", "amber", "red", "purple", "gray", "teal", "pink");

    @Transactional
    public List<TagView> saveTag(AuthenticatedUser me, UUID orgId, UUID id, TagSave req) {
        OrgContext ctx = access.require(me, orgId, Permission.MEMBERS_MANAGE);
        String name = req == null || req.name() == null ? "" : req.name().trim();
        if (name.isEmpty() || name.length() > 40) throw ApiException.badRequest("A tag needs a name (up to 40 characters).");
        String color = req.color() == null || req.color().isBlank() ? "blue" : req.color().trim().toLowerCase(Locale.ROOT);
        if (!COLORS.contains(color)) throw ApiException.badRequest("Colour is one of " + String.join(", ", new TreeSet<>(COLORS)) + ".");
        try {
            if (id == null) jdbc.update("insert into connect_tag (id, org_id, name, color, created_at) values (:id, :o, :n, :c, :now)",
                    p("id", UUID.randomUUID()).addValue("o", ctx.orgId()).addValue("n", name).addValue("c", color).addValue("now", ts(clock.instant())));
            else if (jdbc.update("update connect_tag set name = :n, color = :c where id = :id and org_id = :o",
                    p("id", id).addValue("o", ctx.orgId()).addValue("n", name).addValue("c", color)) == 0) throw ApiException.notFound("Tag");
        } catch (DuplicateKeyException e) {
            throw ApiException.conflict("There's already a tag called " + name + ".");
        }
        audit.recordOrg(ctx.orgId(), me.userId(), me.deviceId(), id == null ? "INBOX_TAG_CREATED" : "INBOX_TAG_UPDATED", "tag", String.valueOf(id), "SUCCESS", name);
        return tagList(me, orgId);
    }

    @Transactional
    public List<TagView> deleteTag(AuthenticatedUser me, UUID orgId, UUID id) {
        OrgContext ctx = access.require(me, orgId, Permission.MEMBERS_MANAGE);
        if (jdbc.update("delete from connect_tag where id = :id and org_id = :o", p("id", id).addValue("o", ctx.orgId())) == 0) throw ApiException.notFound("Tag");
        audit.recordOrg(ctx.orgId(), me.userId(), me.deviceId(), "INBOX_TAG_DELETED", "tag", id.toString(), "SUCCESS", null);
        return tagList(me, orgId);
    }

    @Transactional(readOnly = true)
    public Settings settings(AuthenticatedUser me, UUID orgId) {
        OrgContext ctx = access.require(me, orgId, Permission.TASK_VIEW);
        return settings(ctx.orgId());
    }

    Settings settings(UUID orgId) {
        List<Settings> s = jdbc.query("select days, start_time, end_time, time_zone, first_response_mins, resolution_mins, escalate_on_breach from connect_inbox_settings where org_id = :o",
                p("o", orgId), (r, i) -> new Settings(r.getString(1), r.getString(2), r.getString(3), r.getString(4), r.getInt(5), r.getInt(6), r.getBoolean(7)));
        return s.isEmpty() ? new Settings("MON,TUE,WED,THU,FRI,SAT", "09:00", "18:00", "Asia/Kolkata", 30, 480, true) : s.get(0);
    }

    @Transactional
    public Settings saveSettings(AuthenticatedUser me, UUID orgId, Settings req) {
        OrgContext ctx = access.require(me, orgId, Permission.MEMBERS_MANAGE);
        if (req == null) throw ApiException.badRequest("Send the inbox settings.");
        BusinessHours h;
        try { h = BusinessHours.parse(req.days(), req.startTime(), req.endTime(), req.timeZone()); } catch (IllegalArgumentException e) { throw ApiException.badRequest(e.getMessage()); }
        int fr = Objects.requireNonNull(minutes(req.firstResponseMins(), "First response")), rs = Objects.requireNonNull(minutes(req.resolutionMins(), "Resolution"));
        if (rs < fr) throw ApiException.badRequest("The resolution target must be at least as long as the first-response target.");
        String days = h.days().stream().sorted().map(d -> d.name().substring(0, 3)).reduce((a, b) -> a + "," + b).orElse("");
        jdbc.update("insert into connect_inbox_settings (org_id, days, start_time, end_time, time_zone, first_response_mins, resolution_mins, escalate_on_breach, updated_at) "
                + "values (:o, :d, :s, :e, :z, :fr, :rs, :esc, :now) on conflict (org_id) do update set days = excluded.days, start_time = excluded.start_time, "
                + "end_time = excluded.end_time, time_zone = excluded.time_zone, first_response_mins = excluded.first_response_mins, resolution_mins = excluded.resolution_mins, "
                + "escalate_on_breach = excluded.escalate_on_breach, updated_at = excluded.updated_at",
                p("o", ctx.orgId()).addValue("d", days).addValue("s", req.startTime().trim()).addValue("e", req.endTime().trim()).addValue("z", h.zone().getId())
                        .addValue("fr", fr).addValue("rs", rs).addValue("esc", req.escalateOnBreach()).addValue("now", ts(clock.instant())));
        audit.recordOrg(ctx.orgId(), me.userId(), me.deviceId(), "INBOX_SETTINGS_UPDATED", "org", ctx.orgId().toString(), "SUCCESS", null);
        return settings(ctx.orgId());
    }

    private static Integer minutes(Integer v, String what) {
        if (v == null) return null;
        if (v < 1 || v > 60 * 24 * 30) throw ApiException.badRequest(what + " target is between 1 minute and 30 days.");
        return v;
    }

    // ================================================================== SLA clocks

    BusinessHours hours(Settings s) {
        try { return BusinessHours.parse(s.days(), s.startTime(), s.endTime(), s.timeZone()); } catch (IllegalArgumentException e) { return BusinessHours.ALWAYS; }
    }

    /** Sets the due times from the handover moment, the org's working hours and the department's targets (if any). */
    void startSla(UUID conversationId, boolean recompute) {
        Map<String, Object> c = jdbc.queryForList("select c.org_id, c.handoff_at, c.status, d.first_response_mins, d.resolution_mins, c.sla_first_due_at "
                + "from connect_conversation c left join connect_department d on d.id = c.department_id where c.id = :id", p("id", conversationId)).stream().findFirst().orElse(null);
        if (c == null || !"HANDOFF".equals(c.get("status")) || c.get("handoff_at") == null) return;
        if (!recompute && c.get("sla_first_due_at") != null) return;
        Settings s = settings((UUID) c.get("org_id"));
        BusinessHours h = hours(s);
        Instant from = inst(c.get("handoff_at"));
        int fr = c.get("first_response_mins") != null ? (Integer) c.get("first_response_mins") : s.firstResponseMins();
        int rs = c.get("resolution_mins") != null ? (Integer) c.get("resolution_mins") : s.resolutionMins();
        jdbc.update("update connect_conversation set sla_first_due_at = :f, sla_resolution_due_at = :r where id = :id",
                p("f", ts(h.plusWorkingMinutes(from, fr))).addValue("r", ts(h.plusWorkingMinutes(from, rs))).addValue("id", conversationId));
    }

    /** Fills missing SLA clocks, records breaches (once each), alerts the owner and escalates when the org asks for it. */
    @Scheduled(fixedDelayString = "${exiwave.connect.inbox.sweep:PT30S}", initialDelayString = "PT40S")
    public void sweep() {
        try { sweepOnce(); } catch (RuntimeException e) { log.warn("inbox sweep failed: {}", e.toString()); }
    }

    public void sweepOnce() {
        for (UUID id : jdbc.queryForList("select id from connect_conversation where status = 'HANDOFF' and handoff_at is not null and sla_first_due_at is null limit 500",
                new MapSqlParameterSource(), UUID.class)) tx.executeWithoutResult(s -> startSla(id, false));
        Instant now = clock.instant();
        breach(now, "first", "update connect_conversation set sla_first_breached_at = :now where status = 'HANDOFF' and first_response_at is null "
                + "and sla_first_breached_at is null and sla_first_due_at < :now returning id, org_id, assignee_user_id, department_id");
        breach(now, "resolution", "update connect_conversation set sla_resolution_breached_at = :now where status = 'HANDOFF' "
                + "and sla_resolution_breached_at is null and sla_resolution_due_at < :now returning id, org_id, assignee_user_id, department_id");
    }

    private void breach(Instant now, String which, String sql) {
        tx.executeWithoutResult(s -> {
            List<Map<String, Object>> hit = jdbc.queryForList(sql, p("now", ts(now)));   // each row is claimed by exactly one instance
            for (Map<String, Object> r : hit) {
                UUID id = (UUID) r.get("id"), org = (UUID) r.get("org_id"), a = (UUID) r.get("assignee_user_id"), d = (UUID) r.get("department_id");
                String what = "first".equals(which) ? "First-response target missed" : "Resolution target missed";
                event(id, org, null, "SLA_BREACHED", what, now);
                Set<UUID> tell = new LinkedHashSet<>();
                if (a != null) tell.add(a);
                tell.addAll(bosses(org, d));
                for (UUID u : tell) alert(org, u, id, "SLA breached", what + " on a customer chat.", "breach:" + which);
                if (settings(org).escalateOnBreach()) {
                    int n = jdbc.update("update connect_conversation set escalated_at = :now where id = :id and escalated_at is null", p("now", ts(now)).addValue("id", id));
                    if (n > 0) event(id, org, null, "ESCALATED", what + " (automatic)", now);
                }
                changed(org, id, "sla");
            }
        });
    }

    /** Owners, admins and the department's lead. */
    private List<UUID> bosses(UUID orgId, UUID department) {
        Set<UUID> out = new LinkedHashSet<>();
        for (OrgRole r : List.of(OrgRole.ORG_OWNER, OrgRole.ORG_ADMIN))
            members.findByOrgIdAndStatusAndRole(orgId, MemberStatus.ACTIVE, r).forEach(m -> out.add(m.getUserId()));
        if (department != null) out.addAll(jdbc.queryForList("select lead_user_id from connect_department where id = :d and lead_user_id is not null", p("d", department), UUID.class));
        return new ArrayList<>(out);
    }

    // ================================================================== events, alerts, live frames

    private void event(UUID conversationId, UUID orgId, UUID actor, String kind, String detail, Instant at) {
        jdbc.update("insert into connect_conversation_event (id, conversation_id, org_id, actor_user_id, kind, detail, created_at) values (:id, :c, :o, :a, :k, :d, :at)",
                p("id", UUID.randomUUID()).addValue("c", conversationId).addValue("o", orgId).addValue("a", actor).addValue("k", kind).addValue("d", cut(detail, 300)).addValue("at", ts(at)));
    }

    private void alert(UUID orgId, UUID userId, UUID conversationId, String subject, String body, String why) {
        try {
            notifications.save(ConnectNotification.create().setOrgId(orgId).setChannel(NotificationChannel.IN_APP).setRecipient(userId.toString())
                    .setRecipientUserId(userId).setSubject(cut(subject, 200)).setBody(cut(body, 2000))
                    .setNodeId(cut("inbox:" + conversationId.toString().substring(0, 8) + ":" + why, 64))
                    .setStatus(NotificationStatus.SENT).setDetail("Team inbox").setCreatedAt(clock.instant()));
            Map<String, String> data = new LinkedHashMap<>();
            data.put("title", cut(subject, 120));
            data.put("orgId", orgId.toString());
            data.put("conversationId", conversationId.toString());
            events.publishEvent(new DomainEvents.PushRequested(userId, null, PUSH, "inbox:" + conversationId + ":" + why + ":" + userId, data, true, false));
        } catch (RuntimeException e) {
            log.warn("inbox alert to {} failed: {}", userId, e.toString());   // never blocks the action
        }
    }

    private void changed(UUID orgId, UUID conversationId, String kind) { events.publishEvent(new InboxChanged(orgId, conversationId, kind)); }

    /** After commit: start SLA clocks for a new handover, then tell the team's open consoles (ids only, no content). */
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    public void onChanged(InboxChanged e) {
        try {
            if ("handoff".equals(e.kind()) && e.conversationId() != null) tx.executeWithoutResult(s -> startSla(e.conversationId(), false));
            Map<String, Object> data = new LinkedHashMap<>();
            data.put("orgId", e.orgId().toString());
            if (e.conversationId() != null) data.put("conversationId", e.conversationId().toString());
            data.put("kind", e.kind());
            for (OrgMember m : members.findByOrgIdAndStatusOrderByCreatedAt(e.orgId(), MemberStatus.ACTIVE, PageRequest.of(0, 500)))
                if (Permission.of(m.getRole()).contains(Permission.TASK_VIEW))
                    for (Device d : devices.findByUserIdAndRevokedAtIsNullOrderByCreatedAtAsc(m.getUserId()))
                        events.publishEvent(new DomainEvents.RealtimeFrame(m.getUserId(), d.getId(), FRAME, data));
        } catch (RuntimeException ex) {
            log.warn("inbox live update failed: {}", ex.toString());
        }
    }

    // ================================================================== helpers

    private String name(UUID userId) {
        if (userId == null) return "nobody";
        UserRef r = directory.ref(userId);
        return r == null || r.displayName() == null ? "a team member" : r.displayName();
    }

    private static MapSqlParameterSource p(String k, Object v) { return new MapSqlParameterSource(k, v); }
    private static Timestamp ts(Instant i) { return i == null ? null : Timestamp.from(i); }
    private static long num(Object o) { return o == null ? 0 : ((Number) o).longValue(); }
    private static String cut(String s, int max) { return s == null ? null : s.length() <= max ? s : s.substring(0, max); }
    private static Instant inst(Object o) {
        if (o == null) return null;
        if (o instanceof Timestamp t) return t.toInstant();
        if (o instanceof OffsetDateTime d) return d.toInstant();
        if (o instanceof Instant i) return i;
        throw new IllegalArgumentException(o.getClass().getName());
    }
}
