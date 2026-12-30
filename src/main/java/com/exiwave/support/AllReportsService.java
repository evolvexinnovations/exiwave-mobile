package com.exiwave.support;

import com.exiwave.common.api.PageResponse;
import com.exiwave.common.audit.AuditService;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.connect.access.ConnectAccess;
import com.exiwave.connect.domain.ConnectEnums.PlatformRole;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.util.*;

/**
 * 29 Dec (tester row 45: "reports submitted from the modules are not appearing in the Super Admin dashboard").
 * Reports were kept in three places, each shown on a different console page (or none):
 * <ul>
 *   <li>{@code abuse_report} — Report on a person, group, status, channel or circle inside the app (Threat
 *       Intelligence → Reports only when ExiSIP is on);</li>
 *   <li>{@code business_report} — Report business (only as a count on Business Accounts);</li>
 *   <li>{@code support_request} kind REPORT — Settings → Help & support (Help & reports).</li>
 * </ul>
 * This is ONE list of all of them for Admin Console → Help & reports → All reports: module, what was reported, the
 * reason and the reporter's note, who reported it, when, and its status — with Mark reviewed / Dismiss. A support
 * report also files an abuse report; that copy is not listed twice. Nothing here shows chat content.
 */
@Service
public class AllReportsService {
    private final JdbcTemplate jdbc;
    private final ConnectAccess access;
    private final AuditService audit;
    private final Clock clock;
    private final PersonPlaces places;

    public AllReportsService(JdbcTemplate jdbc, ConnectAccess access, AuditService audit, Clock clock, PersonPlaces places) {
        this.jdbc = jdbc;
        this.access = access;
        this.audit = audit;
        this.clock = clock;
        this.places = places;
    }

    /** One report, whichever module it came from. status: OPEN | REVIEWED | DISMISSED. */
    public record ReportRow(String source, UUID id, String module, String title, String target, String description,
                            UUID reporterId, String reporterName, String reporterPhone, Instant createdAt, String status,
                            UUID reportedUserId, PersonPlaces.Person reporter, PersonPlaces.Person reported) {}
    // 30 Dec (owner): reporterPhone is the FULL number for super admins (it was masked for them by mistake) and the
    // masked number for other platform admins. reporter / reported (full number, profile place, last sign-in place or
    // IP, phone GPS when the person allowed it) are filled for super admins only, and the list is audited.

    // module from the abuse report's target columns (most specific first)
    private static final String UNION = """
            select 'ABUSE' as source, a.id, a.created_at, a.reporter_id,
                   case when a.status_id is not null then 'STATUS' when a.channel_id is not null then 'CHANNEL'
                        when a.community_id is not null then 'CIRCLE' when a.group_id is not null then 'GROUP' else 'CHAT' end as module,
                   a.category as title,
                   case when a.channel_id is not null then (select ch.name from channel ch where ch.id = a.channel_id)
                        when a.community_id is not null then (select c.name from circle c where c.id = a.community_id)
                        when a.group_id is not null then (select g.name from group_chat g where g.id = a.group_id)
                        else (select coalesce(nullif(t.display_name, ''), t.username, '') from app_user t where t.id = a.reported_user_id) end as target,
                   a.note as description,
                   case a.state when 'OPEN' then 'OPEN' when 'DISMISSED' then 'DISMISSED' else 'REVIEWED' end as status,
                   a.reported_user_id as reported_id
              from abuse_report a
             where not exists (select 1 from support_request s where s.abuse_report_id = a.id)
            union all
            select 'BUSINESS', b.id, b.created_at, b.reporter_id, 'BUSINESS', b.reason,
                   (select coalesce(nullif(ba.display_name, ''), ba.handle) from business_account ba where ba.id = b.business_account_id),
                   coalesce(b.note, ''),
                   case b.status when 'OPEN' then 'OPEN' when 'DISMISSED' then 'DISMISSED' else 'REVIEWED' end,
                   (select ba.user_id from business_account ba where ba.id = b.business_account_id)
              from business_report b
            union all
            select 'SUPPORT', s.id, s.created_at, s.user_id, s.about, coalesce(s.category, 'OTHER'), s.target_name, s.message,
                   case s.state when 'OPEN' then 'OPEN' else 'REVIEWED' end,
                   case when s.about = 'CHAT' then s.target_id when s.about = 'STATUS' then (select sp.author_id from status_post sp where sp.id = s.target_id) end
              from support_request s
             where s.kind = 'REPORT'
            """;

    public PageResponse<ReportRow> list(AuthenticatedUser me, String status, String module, int page, int size) {
        access.requirePlatform(me);
        boolean superAdmin = access.platformRole(me.userId()).orElse(null) == PlatformRole.SUPER_ADMIN;
        String st = blank(status) ? null : status;
        if (st != null && !st.matches("OPEN|REVIEWED|DISMISSED")) throw ApiException.badRequest("Unknown status.");
        String mod = blank(module) ? null : module;
        if (mod != null && !mod.matches("CHAT|GROUP|CIRCLE|CHANNEL|STATUS|BUSINESS|OTHER")) throw ApiException.badRequest("Unknown module.");
        int sz = Math.min(Math.max(size, 1), 100), pg = Math.max(page, 0);
        String where = " where (?::varchar is null or x.status = ?) and (?::varchar is null or x.module = ?)";
        Object[] args = { st, st, mod, mod };
        long total = Objects.requireNonNullElse(jdbc.queryForObject("select count(*) from (" + UNION + ") x" + where, Long.class, args), 0L);
        List<Object> a = new ArrayList<>(Arrays.asList(args));
        a.add(sz); a.add(pg * sz);
        List<ReportRow> rows = jdbc.query(
                "select x.source, x.id, x.module, x.title, x.target, x.description, x.reporter_id, u.display_name, u.phone_e164, x.created_at, x.status, x.reported_id"
                        + " from (" + UNION + ") x left join app_user u on u.id = x.reporter_id" + where
                        + " order by case x.status when 'OPEN' then 0 else 1 end, x.created_at desc limit ? offset ?",
                (rs, i) -> {
                    Timestamp t = rs.getTimestamp(10);
                    return new ReportRow(rs.getString(1), rs.getObject(2, UUID.class), rs.getString(3), rs.getString(4), nz(rs.getString(5)), nz(rs.getString(6)),
                            rs.getObject(7, UUID.class), nz(rs.getString(8)), superAdmin ? rs.getString(9) : SupportService.mask(rs.getString(9)),
                            t == null ? null : t.toInstant(), rs.getString(11), rs.getObject(12, UUID.class), null, null);
                }, a.toArray());
        if (superAdmin && !rows.isEmpty()) {
            List<UUID> people = new ArrayList<>();
            rows.forEach(r -> { people.add(r.reporterId()); people.add(r.reportedUserId()); });
            Map<UUID, PersonPlaces.Person> who = places.of(people);
            rows = rows.stream().map(r -> new ReportRow(r.source(), r.id(), r.module(), r.title(), r.target(), r.description(), r.reporterId(), r.reporterName(),
                    r.reporterPhone(), r.createdAt(), r.status(), r.reportedUserId(), who.get(r.reporterId()),
                    r.reportedUserId() == null ? null : who.get(r.reportedUserId()))).toList();
        }
        if (superAdmin && !rows.isEmpty()) audit.record(me.userId(), me.deviceId(), "ADMIN_VIEWED_ALL_REPORTS", "report", "list", "SUCCESS", "page " + pg);
        int pages = (int) Math.ceil(total / (double) sz);
        return new PageResponse<>(rows, pg, sz, total, pages, pg + 1 < pages);
    }

    /** Mark reviewed, dismiss, or reopen a report in its own table. */
    @Transactional
    public void setStatus(AuthenticatedUser me, String source, UUID id, String status) {
        access.requirePlatform(me);
        if (status == null || !status.matches("OPEN|REVIEWED|DISMISSED")) throw ApiException.badRequest("Unknown status.");
        Instant now = clock.instant();
        int n = switch (source == null ? "" : source) {
            case "ABUSE" -> jdbc.update("update abuse_report set state = ?, reviewed_by = ?, reviewed_at = ? where id = ?",
                    status, "OPEN".equals(status) ? null : me.userId(), "OPEN".equals(status) ? null : Timestamp.from(now), id);
            case "BUSINESS" -> jdbc.update("update business_report set status = ? where id = ?",
                    switch (status) { case "REVIEWED" -> "ACTIONED"; case "DISMISSED" -> "DISMISSED"; default -> "OPEN"; }, id);
            case "SUPPORT" -> jdbc.update("update support_request set state = ?, handled_by = ?, handled_at = ? where id = ? and kind = 'REPORT'",
                    "OPEN".equals(status) ? "OPEN" : "CLOSED", me.userId(), Timestamp.from(now), id);
            default -> throw ApiException.badRequest("Unknown report source.");
        };
        if (n == 0) throw ApiException.notFound("Report");
        audit.record(me.userId(), me.deviceId(), "ADMIN_REPORT_STATUS", source.toLowerCase(Locale.ROOT) + "_report", id.toString(), "SUCCESS", status);
    }

    private static boolean blank(String s) { return s == null || s.isBlank(); }
    private static String nz(String s) { return s == null ? "" : s; }
}
