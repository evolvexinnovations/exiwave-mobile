package com.exiwave.support;

import com.exiwave.abuse.AbuseService;
import com.exiwave.common.api.PageResponse;
import com.exiwave.common.audit.AuditService;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.connect.access.ConnectAccess;
import com.exiwave.connect.domain.ConnectEnums.PlatformRole;
import com.exiwave.messaging.MessagingService;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.*;

/**
 * 23 Dec (owner): Settings → Help & support asks whether the person wants to <b>report</b> something or <b>needs
 * help</b>, about a chat, group, circle or channel (or something else). Staff read the requests in the Admin Console →
 * Help & reports and answer; the answer reaches the person as a chat message from ExiWave (the official account), and
 * the app shows it under "My requests" too.
 *
 * <p>A report also files an abuse report (so the existing "Reports" counts on people, groups and channels keep working;
 * an optional block for chats). Filing never tells the reported person anything. Message text is what the person typed
 * for ExiWave staff, never chat content.
 */
@Service
public class SupportService {
    static final int PER_DAY = 10;
    private final JdbcTemplate jdbc;
    private final AbuseService abuse;
    private final ConnectAccess access;
    private final MessagingService messaging;
    private final RateLimiter rateLimiter;
    private final AuditService audit;
    private final Clock clock;
    @org.springframework.beans.factory.annotation.Autowired private PersonPlaces places;

    public SupportService(JdbcTemplate jdbc, AbuseService abuse, ConnectAccess access, MessagingService messaging, RateLimiter rateLimiter, AuditService audit, Clock clock) {
        this.jdbc = jdbc;
        this.abuse = abuse;
        this.access = access;
        this.messaging = messaging;
        this.rateLimiter = rateLimiter;
        this.audit = audit;
        this.clock = clock;
    }

    public record NewRequest(@NotNull @Pattern(regexp = "REPORT|HELP") String kind, @NotNull @Pattern(regexp = "CHAT|GROUP|CIRCLE|CHANNEL|STATUS|OTHER") String about,
                             UUID targetId, @Size(max = 120) String targetName, @Pattern(regexp = "SPAM|HARASSMENT|ILLEGAL|OTHER") String category,
                             @Size(max = 1000) String message, boolean alsoBlock) {}
    /** What the person sees about their own request. */
    public record MyRequest(UUID id, String kind, String about, String targetName, String category, String message, String state, String reply, Instant answeredAt, Instant createdAt) {}
    /** What staff see. The full phone number only for super administrators. */
    public record AdminRequest(UUID id, String kind, String about, UUID targetId, String targetName, String targetNow, String category, String message, String state,
                               String reply, Instant handledAt, String handledBy, Instant createdAt, UUID userId, String userName, String username, String phone,
                               PersonPlaces.Person person, PersonPlaces.Person reported) {
        // 30 Dec (owner): person = who sent it, reported = the other person of a CHAT request; full number, profile
        // place, last sign-in place or IP, phone GPS when they allowed it. Super admins only (null for others).
        AdminRequest with(PersonPlaces.Person p, PersonPlaces.Person r) {
            return new AdminRequest(id, kind, about, targetId, targetName, targetNow, category, message, state, reply, handledAt, handledBy, createdAt,
                    userId, userName, username, phone, p, r);
        }
    }

    @Transactional
    public MyRequest create(AuthenticatedUser me, NewRequest req) {
        String msg = req.message() == null ? "" : req.message().trim();
        boolean report = "REPORT".equals(req.kind());
        if (!report && msg.isEmpty()) throw ApiException.badRequest("Tell us what you need help with.");
        if (report && req.category() == null) throw ApiException.badRequest("Choose what's wrong.");
        if (report && "OTHER".equals(req.about())) throw ApiException.badRequest("Choose the chat, group, circle, channel or status you want to report.");
        if (!"OTHER".equals(req.about()) && req.targetId() == null && report) throw ApiException.badRequest("Choose what you want to report.");
        if (req.targetId() != null) requireTarget(me, req.about(), req.targetId());
        rateLimiter.check("support:request:" + me.userId(), PER_DAY, Duration.ofDays(1));
        Instant now = clock.instant();
        UUID abuseId = null;
        if (report) {
            UUID t = req.targetId();
            AbuseService.ReportRequest ar = switch (req.about()) {
                case "CHAT" -> new AbuseService.ReportRequest(t, null, null, req.category(), cut(msg, 500), req.alsoBlock(), null, null);
                case "GROUP" -> new AbuseService.ReportRequest(null, t, null, req.category(), cut(msg, 500), false, null, null);
                case "CHANNEL" -> new AbuseService.ReportRequest(null, null, null, req.category(), cut(msg, 500), false, t, null);
                // 30 Dec (owner: reports of statuses reach Super Admin too): the status and the person who posted it.
                case "STATUS" -> new AbuseService.ReportRequest(statusAuthor(t), null, t, req.category(), cut(msg, 500), false, null, null);
                default -> new AbuseService.ReportRequest(null, null, null, req.category(), cut(msg, 500), false, null, t);
            };
            abuseId = abuse.report(me, ar).id();
        }
        UUID id = UUID.randomUUID();
        String name = req.targetName() == null ? "" : cut(req.targetName().trim(), 120);
        jdbc.update("insert into support_request (id, user_id, kind, about, target_id, target_name, category, message, abuse_report_id, created_at) values (?,?,?,?,?,?,?,?,?,?)",
                id, me.userId(), req.kind(), req.about(), req.targetId(), name, report ? req.category() : null, msg, abuseId, Timestamp.from(now));
        audit.success(me.userId(), me.deviceId(), report ? "SUPPORT_REPORT_FILED" : "SUPPORT_HELP_REQUESTED", "support_request", id.toString());
        return new MyRequest(id, req.kind(), req.about(), name, report ? req.category() : null, msg, "OPEN", null, null, now);
    }

    /** The person's own requests, newest first (the app's "My requests"). */
    @Transactional(readOnly = true)
    public List<MyRequest> mine(AuthenticatedUser me) {
        return jdbc.query("select id, kind, about, target_name, category, message, state, reply, handled_at, created_at from support_request where user_id = ? order by created_at desc limit 50",
                (rs, i) -> new MyRequest(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5), rs.getString(6), rs.getString(7),
                        rs.getString(8), ts(rs, 9), ts(rs, 10)), me.userId());
    }

    // ------------------------------------------------------------------ staff

    @Transactional(readOnly = true)
    public PageResponse<AdminRequest> list(AuthenticatedUser me, String state, String kind, int page, int size) {
        access.requirePlatform(me);
        boolean superAdmin = isSuper(me);
        int sz = Math.min(Math.max(size, 1), 100), pg = Math.max(page, 0);
        String st = state == null || state.isBlank() ? null : state;
        if (st != null && !st.matches("OPEN|ANSWERED|CLOSED")) throw ApiException.badRequest("Unknown state.");
        String k = kind == null || kind.isBlank() ? null : kind;
        if (k != null && !k.matches("REPORT|HELP")) throw ApiException.badRequest("Unknown kind.");
        String where = " where (?::varchar is null or r.state = ?) and (?::varchar is null or r.kind = ?)";
        Object[] args = { st, st, k, k };
        long total = Objects.requireNonNullElse(jdbc.queryForObject("select count(*) from support_request r" + where, Long.class, args), 0L);
        List<Object> a = new ArrayList<>(Arrays.asList(args));
        a.add(sz); a.add(pg * sz);
        List<AdminRequest> rows = jdbc.query(ADMIN_SELECT + where + " order by case r.state when 'OPEN' then 0 else 1 end, r.created_at desc limit ? offset ?",
                (rs, i) -> admin(rs, superAdmin), a.toArray());
        if (superAdmin) rows = withPlaces(rows);
        if (superAdmin && !rows.isEmpty()) audit.record(me.userId(), me.deviceId(), "ADMIN_VIEWED_SUPPORT_REQUESTS", "support_request", "list", "SUCCESS", "page " + pg);
        int pages = (int) Math.ceil(total / (double) sz);
        return new PageResponse<>(rows, pg, sz, total, pages, pg + 1 < pages);
    }

    /** Answers the person: a chat message from ExiWave, and the request shows the answer in "My requests". */
    @Transactional
    public AdminRequest reply(AuthenticatedUser me, UUID id, String text, boolean close) {
        access.requirePlatform(me);
        String t = text == null ? "" : text.trim();
        if (t.isEmpty()) throw ApiException.badRequest("Write the answer.");
        if (t.length() > 1000) throw ApiException.badRequest("Keep the answer under 1,000 characters.");
        Row r = row(id);
        Instant now = clock.instant();
        String chat = "ExiWave Support — about your " + ("REPORT".equals(r.kind()) ? "report" : "request") + (r.targetName().isBlank() ? "" : " (" + r.targetName() + ")") + ":\n\n" + t;
        messaging.sendOfficialAnnouncement(UUID.randomUUID(), r.userId(), chat, now, null, null);
        jdbc.update("update support_request set state = ?, reply = ?, handled_by = ?, handled_at = ? where id = ?", close ? "CLOSED" : "ANSWERED", t, me.userId(), Timestamp.from(now), id);
        audit.record(me.userId(), me.deviceId(), "SUPPORT_REQUEST_ANSWERED", "support_request", id.toString(), "SUCCESS", null);
        return get(me, id);
    }

    @Transactional
    public AdminRequest setState(AuthenticatedUser me, UUID id, String state) {
        access.requirePlatform(me);
        if (state == null || !state.matches("OPEN|CLOSED")) throw ApiException.badRequest("Unknown state.");
        Row r = row(id);
        jdbc.update("update support_request set state = ?, handled_by = ?, handled_at = ? where id = ?", state, me.userId(), Timestamp.from(clock.instant()), id);
        if (r.abuseReportId() != null && "CLOSED".equals(state)) {
            try { abuse.review(r.abuseReportId(), "REVIEWED"); } catch (ApiException ignored) { /* the report was already removed */ }
        }
        audit.record(me.userId(), me.deviceId(), "SUPPORT_REQUEST_" + state, "support_request", id.toString(), "SUCCESS", null);
        return get(me, id);
    }

    @Transactional(readOnly = true)
    public AdminRequest get(AuthenticatedUser me, UUID id) {
        access.requirePlatform(me);
        boolean superAdmin = isSuper(me);
        List<AdminRequest> one = jdbc.query(ADMIN_SELECT + " where r.id = ?", (rs, i) -> admin(rs, superAdmin), id);
        if (one.isEmpty()) throw ApiException.notFound("Request");
        return superAdmin ? withPlaces(one).get(0) : one.get(0);
    }

    // ------------------------------------------------------------------ helpers

    private static final String ADMIN_SELECT = """
            select r.id, r.kind, r.about, r.target_id, r.target_name,
                   case r.about when 'CHAT' then (select coalesce(nullif(t.display_name, ''), '') || coalesce(' (@' || t.username || ')', '') from app_user t where t.id = r.target_id)
                                when 'GROUP' then (select g.name from group_chat g where g.id = r.target_id)
                                when 'CIRCLE' then (select c.name from circle c where c.id = r.target_id)
                                when 'CHANNEL' then (select ch.name from channel ch where ch.id = r.target_id) end as target_now,
                   r.category, r.message, r.state, r.reply, r.handled_at, (select h.display_name from app_user h where h.id = r.handled_by), r.created_at,
                   u.id, u.display_name, u.username, u.phone_e164
              from support_request r join app_user u on u.id = r.user_id""";

    private AdminRequest admin(ResultSet rs, boolean superAdmin) throws SQLException {
        String phone = rs.getString(17);
        return new AdminRequest(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getObject(4, UUID.class), rs.getString(5), rs.getString(6),
                rs.getString(7), rs.getString(8), rs.getString(9), rs.getString(10), ts(rs, 11), rs.getString(12), ts(rs, 13), rs.getObject(14, UUID.class),
                rs.getString(15), rs.getString(16), superAdmin ? phone : mask(phone), null, null);
    }

    private List<AdminRequest> withPlaces(List<AdminRequest> rows) {
        if (rows.isEmpty() || places == null) return rows;
        List<UUID> people = new ArrayList<>();
        rows.forEach(r -> { people.add(r.userId()); if ("CHAT".equals(r.about())) people.add(r.targetId()); });
        Map<UUID, PersonPlaces.Person> who = places.of(people);
        return rows.stream().map(r -> r.with(who.get(r.userId()), "CHAT".equals(r.about()) && r.targetId() != null ? who.get(r.targetId()) : null)).toList();
    }

    private record Row(UUID userId, String kind, String targetName, UUID abuseReportId) {}

    private Row row(UUID id) {
        return jdbc.query("select user_id, kind, target_name, abuse_report_id from support_request where id = ?",
                (rs, i) -> new Row(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getObject(4, UUID.class)), id).stream().findFirst()
                .orElseThrow(() -> ApiException.notFound("Request"));
    }

    /** The target must exist; a chat target can't be the person themselves. */
    private void requireTarget(AuthenticatedUser me, String about, UUID target) {
        String table = switch (about) {
            case "CHAT" -> "app_user";
            case "GROUP" -> "group_chat";
            case "CIRCLE" -> "circle";
            case "CHANNEL" -> "channel";
            case "STATUS" -> "status_post";
            default -> null;
        };
        if (table == null) return;
        if ("CHAT".equals(about) && target.equals(me.userId())) throw ApiException.badRequest("You cannot report yourself.");
        Integer n = jdbc.queryForObject("select count(*) from " + table + " where id = ?", Integer.class, target);
        if (n == null || n == 0) throw ApiException.notFound("CHAT".equals(about) ? "Chat" : about.charAt(0) + about.substring(1).toLowerCase());
    }

    private UUID statusAuthor(UUID statusId) {
        List<UUID> a = jdbc.queryForList("select author_id from status_post where id = ?", UUID.class, statusId);
        return a.isEmpty() ? null : a.get(0);
    }

    private boolean isSuper(AuthenticatedUser me) { return access.platformRole(me.userId()).orElse(null) == PlatformRole.SUPER_ADMIN; }

    static String mask(String e164) {
        if (e164 == null || e164.length() < 6) return null;
        return e164.substring(0, 3) + " •••• " + e164.substring(e164.length() - 4);
    }

    private static String cut(String s, int max) { return s.length() > max ? s.substring(0, max) : s; }
    private static Instant ts(ResultSet rs, int i) throws SQLException { Timestamp t = rs.getTimestamp(i); return t == null ? null : t.toInstant(); }
}
