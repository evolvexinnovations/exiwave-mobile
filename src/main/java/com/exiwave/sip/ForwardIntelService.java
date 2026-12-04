package com.exiwave.sip;

import com.exiwave.common.config.ExiWaveProperties;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.sip.Sip.DetectionKind;
import com.exiwave.sip.Sip.Reason;
import com.exiwave.sip.Sip.Risk;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.YearMonth;
import java.time.ZoneOffset;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Pattern;

/**
 * Forwarding intelligence (Phase 4). End-to-end encryption is untouched: the SENDER's phone computes a keyed
 * fingerprint (HMAC-SHA256 with this month's key) of a message it forwards and sends only that. The server counts
 * how often the same fingerprint circulates and how many different people forward it, applies the forwarding
 * limits, and answers recipients' "is this risky?" with a level and plain reasons. It never sees the text.
 *
 * Privacy trade-off (documented): whoever holds the month key can confirm a guessed message. Keys are served
 * only to signed-in apps, rotate monthly, and only forwarded messages are fingerprinted.
 */
@Service
public class ForwardIntelService {
    static final Pattern FP = Pattern.compile("[A-Za-z0-9_-]{22,64}");
    static final Pattern EPOCH = Pattern.compile("\\d{4}-\\d{2}");

    private final JdbcTemplate jdbc;
    private final SipPolicies policies;
    private final DetectionService detections;
    private final TrustService trust;
    private final RateLimiter rateLimiter;
    private final Clock clock;
    private final byte[] master;

    public ForwardIntelService(JdbcTemplate jdbc, SipPolicies policies, DetectionService detections, TrustService trust,
                               RateLimiter rateLimiter, ExiWaveProperties props, Clock clock) {
        this.jdbc = jdbc;
        this.policies = policies;
        this.detections = detections;
        this.trust = trust;
        this.rateLimiter = rateLimiter;
        this.clock = clock;
        String secret = props.security() == null ? null : props.security().jwtSecret();
        // A sub-key derived from the server secret: no new secret to deploy, and the JWT key itself is never served.
        this.master = hmac((secret == null || secret.isBlank() ? "exiwave-dev-only" : secret).getBytes(StandardCharsets.UTF_8), "exi-sip:fingerprint-master");
    }

    // ── keys for phones ──────────────────────────────────────────────────────────────────────────────────
    public record FingerprintKey(String epoch, String key, String previousEpoch, String previousKey, boolean enabled) {}

    public FingerprintKey key() {
        YearMonth now = YearMonth.from(clock.instant().atZone(ZoneOffset.UTC));
        YearMonth prev = now.minusMonths(1);
        boolean on = policies.get(Sip.Product.EXIWAVE, "fingerprints").enabled();
        return new FingerprintKey(now.toString(), on ? keyFor(now.toString()) : "", prev.toString(), on ? keyFor(prev.toString()) : "", on);
    }

    String keyFor(String epoch) { return Base64.getUrlEncoder().withoutPadding().encodeToString(hmac(master, "epoch:" + epoch)); }

    /** What a phone computes (tests and the internal API use it): base64url(HMAC-SHA256(monthKey, normalisedText)). */
    public String fingerprint(String epoch, String normalisedText) {
        byte[] k = Base64.getUrlDecoder().decode(keyFor(epoch));
        return Base64.getUrlEncoder().withoutPadding().encodeToString(hmac(k, normalisedText));
    }

    // ── a forward is about to be sent ────────────────────────────────────────────────────────────────────
    public record ForwardCheck(String risk, List<Reason> reasons, String recommendation, long circulation) {}

    /**
     * Called by the forward trace right after it recorded the forward (same transaction: a refusal undoes it). Applies the per-person hourly limit and the reviewer
     * restriction (when the policy enforces), records the fingerprint, and raises bulk-forwarding / take-over
     * detections. {@code fp}/{@code epoch} are optional (older apps, forwarding a picture without a caption…).
     */
    @Transactional
    public ForwardCheck onForward(UUID userId, Sip.Product product, String epoch, String fp, boolean urlFlagged, UUID forwardEventId, UUID originId) {
        SipPolicies.Policy fw = policies.get(product, "forwarding");
        Instant now = clock.instant();
        if (fw.enabled()) {
            if (fw.enforcing() && trust.restricted(userId)) throw new ApiException(ErrorCode.PERMISSION_DENIED, "Forwarding is turned off for this account while ExiWave reviews it.");
            // WhatsApp-style: one message may be forwarded to at most N chats (the app enforces it too; this stops modified apps).
            int perMessage = Math.max(1, fw.num("maxChatsPerForward"));
            if (fw.enforcing() && originId != null && count("select count(*) from forward_event where forwarder_user_id = ? and origin_id = ? and created_at > ?",
                    userId, originId, Timestamp.from(now.minus(Duration.ofMinutes(10)))) > perMessage)
                throw new ApiException(ErrorCode.RATE_LIMITED, "A message can be forwarded to up to " + perMessage + " chats at a time.");
            int limit = Math.max(1, fw.num("maxForwardsPerHour"));
            int lastHour = count("select count(*) from forward_event where forwarder_user_id = ? and created_at > ?", userId, Timestamp.from(now.minus(Duration.ofHours(1))));
            DetectionRules.Result bulk = DetectionRules.bulkForwarding(lastHour, limit);
            if (bulk.found()) {
                detections.record(product, DetectionKind.BULK_FORWARDING, userId, "user-hour", userId + ":" + now.getEpochSecond() / 3600, bulk, "forwarding");
                if (fw.enforcing()) throw new ApiException(ErrorCode.RATE_LIMITED, "You've forwarded a lot in the last hour. Please try again later.");
            }
            int tkThreshold = policies.get(product, "takeover").num("forwardsAfterNewDevicePerHour");
            boolean newDevice = count("select count(*) from device where user_id = ? and revoked_at is null and created_at > ?", userId, Timestamp.from(now.minus(Duration.ofHours(1)))) > 0;
            DetectionRules.Result tk = DetectionRules.takeover(newDevice, lastHour, Math.max(1, tkThreshold));
            if (tk.found()) detections.record(product, DetectionKind.ACCOUNT_TAKEOVER, userId, "user-hour", userId + ":" + now.getEpochSecond() / 3600, tk, "takeover");
        }
        if (fp == null || fp.isBlank() || !policies.get(product, "fingerprints").enabled()) return new ForwardCheck(Risk.LOW.name(), List.of(), "", 0);
        if (!FP.matcher(fp).matches() || epoch == null || !EPOCH.matcher(epoch).matches() || !validEpoch(epoch, now)) throw ApiException.badRequest("Invalid message fingerprint.");
        UUID fpId = jdbc.queryForObject("""
                insert into exi_message_fingerprint (id, product, epoch, fp, first_seen_at, last_seen_at, forward_count, url_flagged)
                values (?,?,?,?,?,?,1,?)
                on conflict (product, epoch, fp) do update set forward_count = exi_message_fingerprint.forward_count + 1, last_seen_at = excluded.last_seen_at,
                       url_flagged = exi_message_fingerprint.url_flagged or excluded.url_flagged
                returning id""", UUID.class, UUID.randomUUID(), product.name(), epoch, fp, Timestamp.from(now), Timestamp.from(now), urlFlagged);
        int added = jdbc.update("insert into exi_fingerprint_forwarder (fingerprint_id, user_id, first_at) values (?,?,?) on conflict do nothing", fpId, userId, Timestamp.from(now));
        if (added > 0) jdbc.update("update exi_message_fingerprint set distinct_forwarders = distinct_forwarders + 1 where id = ?", fpId);
        if (forwardEventId != null) jdbc.update("update forward_event set fingerprint_id = ?, product = ? where id = ?", fpId, product.name(), forwardEventId);
        ForwardCheck c = assess(fpId, product);
        if (Risk.of(c.risk()).atLeast(Risk.HIGH) && urlFlagged) {
            detections.record(product, DetectionKind.SUSPICIOUS_URL, null, "fingerprint", fpId.toString(),
                    new DetectionRules.Result(Risk.of(c.risk()), c.reasons()), "urls");
        }
        return c;
    }

    // ── recipients ask ───────────────────────────────────────────────────────────────────────────────────
    public ForwardCheck lookup(UUID askingUser, Sip.Product product, String epoch, String fp) {
        rateLimiter.check("sip:fp:lookup:" + askingUser, 300, Duration.ofMinutes(10));
        if (fp == null || !FP.matcher(fp).matches() || epoch == null || !EPOCH.matcher(epoch).matches()) throw ApiException.badRequest("Invalid message fingerprint.");
        UUID id = jdbc.query("select id from exi_message_fingerprint where product = ? and epoch = ? and fp = ?", rs -> rs.next() ? rs.getObject(1, UUID.class) : null, product.name(), epoch, fp);
        if (id == null) return new ForwardCheck(Risk.LOW.name(), List.of(), "", 0);
        return assess(id, product);
    }

    /** A report on a forwarded message counts against its fingerprint. */
    public void reported(UUID fingerprintId) {
        jdbc.update("update exi_message_fingerprint set report_count = report_count + 1 where id = ?", fingerprintId);
    }

    public UUID fingerprintId(Sip.Product product, String epoch, String fp) {
        if (fp == null || epoch == null || !FP.matcher(fp).matches() || !EPOCH.matcher(epoch).matches()) return null;
        return jdbc.query("select id from exi_message_fingerprint where product = ? and epoch = ? and fp = ?", rs -> rs.next() ? rs.getObject(1, UUID.class) : null, product.name(), epoch, fp);
    }

    ForwardCheck assess(UUID fpId, Sip.Product product) {
        Map<String, Object> f = jdbc.queryForMap("select forward_count, distinct_forwarders, report_count, url_flagged from exi_message_fingerprint where id = ?", fpId);
        Integer hops = jdbc.queryForObject("select coalesce(max(hops), 0) from forward_event where fingerprint_id = ?", Integer.class, fpId);
        String originClass = jdbc.query("""
                select t.classification from forward_event e join forward_origin o on o.id = e.origin_id
                  join exi_trust_identity t on t.user_id = o.origin_user_id where e.fingerprint_id = ? limit 1""", rs -> rs.next() ? rs.getString(1) : null, fpId);
        SipPolicies.Policy fw = policies.get(product, "forwarding");
        long circulation = ((Number) f.get("forward_count")).longValue();
        DetectionRules.Result r = DetectionRules.forwardRisk(new DetectionRules.ForwardSignals(circulation, ((Number) f.get("distinct_forwarders")).longValue(),
                hops == null ? 0 : hops, ((Number) f.get("report_count")).intValue(), Boolean.TRUE.equals(f.get("url_flagged")), originClass,
                fw.num("mediumCirculation"), fw.num("highCirculation"), fw.num("criticalCirculation"), fw.num("manyTimesHops")));
        jdbc.update("update exi_message_fingerprint set risk_level = ?, reasons = ? where id = ?", r.risk().name(), DetectionService.cut(Reason.codes(r.reasons()), 500), fpId);
        return new ForwardCheck(r.risk().name(), r.reasons(), DetectionRules.recommendation(r.risk(), r.reasons()), circulation);
    }

    /** Fingerprints older than last month are refused: keys rotate, and stale ones would let old text be counted forever. */
    static boolean validEpoch(String epoch, Instant now) {
        YearMonth e = YearMonth.parse(epoch), cur = YearMonth.from(now.atZone(ZoneOffset.UTC));
        return !e.isAfter(cur) && !e.isBefore(cur.minusMonths(1));
    }

    private int count(String sql, Object... args) { Integer n = jdbc.queryForObject(sql, Integer.class, args); return n == null ? 0 : n; }

    static byte[] hmac(byte[] key, String data) {
        try {
            Mac m = Mac.getInstance("HmacSHA256");
            m.init(new SecretKeySpec(key, "HmacSHA256"));
            return m.doFinal(data.getBytes(StandardCharsets.UTF_8));
        } catch (Exception e) { throw new IllegalStateException(e); }
    }
}
