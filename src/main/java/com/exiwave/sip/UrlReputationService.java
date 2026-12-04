package com.exiwave.sip;

import com.exiwave.common.audit.AuditService;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.connect.access.ConnectAccess;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.net.IDN;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

/**
 * Suspicious URL detection without reading messages (Phase 5). Phones download the list of 8-character hash
 * PREFIXES and check every link locally. Only when a link's hash starts with a listed prefix does the phone ask
 * about that one full hash — so the server learns nothing about ordinary links. Entries are added by reviewers
 * (from reports) and expire. No paid feed is used (owner decision, 4 Dec); one can be added later as source FEED.
 *
 * Normalisation must match the apps exactly: see {@link #normaliseUrl} / {@link #normaliseHost} and the mobile and
 * web copies (urlCheck.ts), which share test vectors.
 */
@Service
public class UrlReputationService {
    private final JdbcTemplate jdbc;
    private final ConnectAccess access;
    private final AuditService audit;
    private final RateLimiter rateLimiter;
    private final Clock clock;

    public UrlReputationService(JdbcTemplate jdbc, ConnectAccess access, AuditService audit, RateLimiter rateLimiter, Clock clock) {
        this.jdbc = jdbc;
        this.access = access;
        this.audit = audit;
        this.rateLimiter = rateLimiter;
        this.clock = clock;
    }

    /** "HTTPS://WWW.Example.com:443/a/b/?utm=1#x" → "example.com/a/b". Null when it isn't an http(s) link. */
    public static String normaliseUrl(String raw) {
        String host = normaliseHost(raw);
        if (host == null) return null;
        try {
            String t = raw.trim();
            if (!t.matches("(?i)^https?://.*")) t = "https://" + t;
            URI u = URI.create(t);
            String path = u.getRawPath() == null ? "" : u.getRawPath();
            while (path.endsWith("/")) path = path.substring(0, path.length() - 1);
            return host + path;
        } catch (Exception e) { return null; }
    }

    /** Lower-case host without "www." and without a trailing dot; internationalised names in their xn-- form. */
    public static String normaliseHost(String raw) {
        if (raw == null) return null;
        try {
            String t = raw.trim();
            if (!t.matches("(?i)^https?://.*")) t = "https://" + t;
            URI u = URI.create(t);
            String scheme = u.getScheme() == null ? "" : u.getScheme().toLowerCase(Locale.ROOT);
            if (!scheme.equals("http") && !scheme.equals("https")) return null;
            String h = u.getHost();
            if (h == null || h.isBlank()) return null;
            h = IDN.toASCII(h.toLowerCase(Locale.ROOT)).replaceAll("\\.$", "");
            if (h.startsWith("www.")) h = h.substring(4);
            return h.isEmpty() || !h.contains(".") ? null : h;
        } catch (Exception e) { return null; }
    }

    public static String sha256(String s) {
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(s.getBytes(StandardCharsets.UTF_8))); }
        catch (Exception e) { throw new IllegalStateException(e); }
    }

    public record Prefixes(List<String> prefixes, String version) {}

    public Prefixes prefixes() {
        Instant now = clock.instant();
        List<String> p = jdbc.queryForList("select distinct prefix from exi_url_reputation where verdict in ('MALICIOUS','SUSPICIOUS') and (expires_at is null or expires_at > ?) order by prefix",
                String.class, Timestamp.from(now));
        return new Prefixes(p, sha256(String.join(",", p)).substring(0, 12));
    }

    public record Verdict(String hash, String kind, String verdict, String category) {}

    /** Full-hash check for links whose prefix matched on the phone (≤ 20 a call). */
    public List<Verdict> check(UUID userId, List<String> hashes) {
        rateLimiter.check("sip:url:" + userId, 120, Duration.ofMinutes(10));
        if (hashes == null || hashes.isEmpty()) return List.of();
        if (hashes.size() > 20) throw ApiException.badRequest("Check at most 20 links at a time.");
        List<Verdict> out = new ArrayList<>();
        Instant now = clock.instant();
        for (String h : hashes) {
            if (h == null || !h.matches("[0-9a-f]{64}")) throw ApiException.badRequest("Invalid link hash.");
            jdbc.query("select kind, verdict, category from exi_url_reputation where hash = ? and (expires_at is null or expires_at > ?)",
                    rs -> { out.add(new Verdict(h, rs.getString(1), rs.getString(2), rs.getString(3))); }, h, Timestamp.from(now));
        }
        return out;
    }

    // ── reviewers ──────────────────────────────────────────────────────────────────────────────────────
    public record Entry(UUID id, String kind, String prefix, String verdict, String category, String source, String note, Instant createdAt, Instant expiresAt) {}

    @Transactional
    public Entry add(AuthenticatedUser me, String urlOrHost, String kind, String verdict, String category, String note, Integer days) {
        access.requirePlatform(me);
        String k = "HOST".equalsIgnoreCase(kind) ? "HOST" : "URL";
        String norm = k.equals("HOST") ? normaliseHost(urlOrHost) : normaliseUrl(urlOrHost);
        if (norm == null) throw ApiException.badRequest("Enter a web address such as example.com or https://example.com/login.");
        String v = List.of("MALICIOUS", "SUSPICIOUS", "SAFE").contains(String.valueOf(verdict).toUpperCase(Locale.ROOT)) ? verdict.toUpperCase(Locale.ROOT) : "SUSPICIOUS";
        String c = List.of("PHISHING", "MALWARE", "SCAM", "SPAM", "OTHER").contains(String.valueOf(category).toUpperCase(Locale.ROOT)) ? category.toUpperCase(Locale.ROOT) : "PHISHING";
        String hash = sha256(norm);
        Instant now = clock.instant();
        Instant exp = days == null || days <= 0 ? now.plus(Duration.ofDays(180)) : now.plus(Duration.ofDays(Math.min(days, 3650)));
        UUID id = UUID.randomUUID();
        jdbc.update("""
                insert into exi_url_reputation (id, kind, hash, prefix, verdict, category, source, note, created_by, created_at, expires_at) values (?,?,?,?,?,?,'ADMIN',?,?,?,?)
                on conflict (kind, hash) do update set verdict = excluded.verdict, category = excluded.category, note = excluded.note, expires_at = excluded.expires_at""",
                id, k, hash, hash.substring(0, 8), v, c, note == null ? "" : note.length() > 300 ? note.substring(0, 300) : note, me.userId(), Timestamp.from(now), Timestamp.from(exp));
        // The address itself goes to the audit log for reviewers' accountability (it is a public site, not personal data).
        audit.record(me.userId(), me.deviceId(), "SIP_URL_LISTED", "url", hash.substring(0, 16), "SUCCESS", v + " " + c + " " + norm);
        return list(me, 1, hash).get(0);
    }

    public List<Entry> list(AuthenticatedUser me, int limit, String hash) {
        access.requirePlatform(me);
        String sql = "select id, kind, prefix, verdict, category, source, note, created_at, expires_at from exi_url_reputation where (cast(? as varchar) is null or hash = cast(? as varchar)) order by created_at desc limit ?";
        return jdbc.query(sql, (rs, i) -> new Entry(rs.getObject(1, UUID.class), rs.getString(2), rs.getString(3), rs.getString(4), rs.getString(5), rs.getString(6), rs.getString(7),
                        rs.getTimestamp(8).toInstant(), rs.getTimestamp(9) == null ? null : rs.getTimestamp(9).toInstant()), hash, hash, Math.min(Math.max(limit, 1), 500));
    }

    @Transactional
    public boolean remove(AuthenticatedUser me, UUID id) {
        access.requirePlatform(me);
        int n = jdbc.update("delete from exi_url_reputation where id = ?", id);
        if (n > 0) audit.record(me.userId(), me.deviceId(), "SIP_URL_REMOVED", "url", id.toString(), "SUCCESS", null);
        return n > 0;
    }

    public long count() {
        Long n = jdbc.queryForObject("select count(*) from exi_url_reputation where verdict in ('MALICIOUS','SUSPICIOUS')", Long.class);
        return n == null ? 0 : n;
    }

    public Map<String, Object> testVector() {
        String u = "https://WWW.Example.com:443/Login/?x=1#top";
        return Map.of("input", u, "url", normaliseUrl(u), "host", normaliseHost(u), "urlHash", sha256(normaliseUrl(u)));
    }
}
