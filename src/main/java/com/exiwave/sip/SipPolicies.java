package com.exiwave.sip;

import com.exiwave.common.error.ApiException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Security policies (the Super Admin configuration wizard): every feature has its own ON/OFF switch and settings.
 * Code holds the safe defaults; the database holds overrides — a global one (product = null) and, on top of it,
 * one per product. Settings are validated against the defaults' keys and types, so a typo can't switch a check off.
 */
@Service
public class SipPolicies {
    public record Policy(String key, boolean enabled, Map<String, Object> settings) {
        public int num(String k) { Object v = settings.get(k); return v instanceof Number n ? n.intValue() : 0; }
        public boolean flag(String k) { return Boolean.TRUE.equals(settings.get(k)); }
        public String text(String k) { Object v = settings.get(k); return v == null ? "" : String.valueOf(v); }
        @SuppressWarnings("unchecked")
        public List<String> list(String k) { Object v = settings.get(k); return v instanceof List<?> l ? (List<String>) l : List.of(); }
        /** OBSERVE = record and explain only; ENFORCE = also act (limit, warn, restrict). */
        public boolean enforcing() { return enabled && !"OBSERVE".equalsIgnoreCase(text("mode")); }
    }

    /** Feature key → (label for the wizard, default ON/OFF, default settings). Order = wizard order. */
    public record Def(String key, String label, String help, boolean enabled, Map<String, Object> settings) {}

    public static final List<Def> DEFAULTS = List.of(
            def("identity", "Identity verification", "Which checks make an account Verified. Phone OTP is always required to sign in.", true,
                    "requireEmail", false, "acceptPasskeyAsVerification", true),
            def("signup_countries", "Sign-up and sign-in by country", "ALL = every country. ALLOW = only the listed countries. BLOCK = everyone except the listed countries. Existing accounts are included only when applyToExisting is on.", true,
                    "mode", "ALL", "countries", List.of(), "applyToExisting", false),
            def("forwarding", "Forwarding limits and alerts", "Limits mass forwarding and warns recipients about messages that circulate unusually.", true,
                    "mode", "ENFORCE", "maxChatsPerForward", 5, "maxForwardsPerHour", 100, "manyTimesHops", 5, "mediumCirculation", 50, "highCirculation", 500, "criticalCirculation", 5000),
            def("fingerprints", "Message fingerprints", "Phones send a keyed fingerprint of forwarded messages only (never the text), so repeated circulation can be counted. Off = no fingerprints are taken or looked up.", true),
            def("spam", "Spam detection", "New accounts messaging many people who don't have them as a contact.", true,
                    "mode", "OBSERVE", "sensitivity", "MEDIUM", "newAccountDays", 7, "distinctStrangersPerHour", 30),
            def("fraud", "Scam and fraud detection", "Scam-wording warnings on phones, impersonation of ExiWave or banks in profile names, and accounts reported by many people.", true,
                    "mode", "OBSERVE", "sensitivity", "MEDIUM", "reportsForIncident", 3),
            def("urls", "Suspicious URL policy", "Links are checked on the phone against hash-prefix lists; matching links show a warning.", true,
                    "mode", "ENFORCE", "warnSuspicious", true, "blockMalicious", false),
            def("attachments", "Attachment scanning", "File-type checks on the phone; full scanning needs an outside scanner (not configured).", false,
                    "mode", "OBSERVE", "blockExecutables", true),
            def("device_trust", "Device trust", "How long a new device counts as new, and what makes it risky.", true,
                    "newDeviceDays", 3),
            def("login_anomaly", "Login anomaly detection", "New country, impossible travel and many new devices.", true,
                    "mode", "ENFORCE", "impossibleTravelHours", 6, "newDevicesPerDay", 3, "alertUserOnNewCountry", true),
            def("takeover", "Account takeover detection", "A new device followed by mass sending or forwarding.", true,
                    "mode", "OBSERVE", "forwardsAfterNewDevicePerHour", 50),
            def("sensitive_info", "Sensitive information protection", "Phones warn before sending card numbers, Aadhaar, OTPs or passwords.", true,
                    "warnBeforeSend", true),
            // 4 Dec (pm, mobile): three phone-side checks the brief lists as their own switches.
            def("qr", "QR code checks", "Web links in scanned QR codes are checked like chat links before they open, whoever shared the code.", true),
            def("unknown_sender", "Unknown sender warnings", "Chats from people who aren't contacts show what helps decide: a new account, reports, review status.", true),
            def("unsafe_files", "Unsafe file warnings", "Phones warn before opening app files, disguised file names and macro documents received in chats.", true),
            def("notifications", "Security notifications", "Whether account owners are told about sign-in and take-over findings, and from which risk level a finding opens an incident for reviewers.", true,
                    "alertUser", true, "alertAdminsAtLeast", "HIGH"));

    private static final Map<String, Def> BY_KEY = new LinkedHashMap<>();
    static { for (Def d : DEFAULTS) BY_KEY.put(d.key(), d); }

    private final JdbcTemplate jdbc;
    private final ObjectMapper mapper;
    private final Clock clock;
    private volatile Map<String, Row> cache = Map.of();
    private volatile Instant cachedAt = Instant.EPOCH;
    private static final Duration TTL = Duration.ofSeconds(30);

    private record Row(String product, String key, boolean enabled, Map<String, Object> settings, int version, Instant updatedAt) {}

    public SipPolicies(JdbcTemplate jdbc, ObjectMapper mapper, Clock clock) {
        this.jdbc = jdbc;
        this.mapper = mapper;
        this.clock = clock;
    }

    /** The effective policy: default ← global override ← product override. */
    public Policy get(Sip.Product product, String key) {
        Def d = BY_KEY.get(key);
        if (d == null) throw new IllegalArgumentException("unknown policy " + key);
        Map<String, Row> rows = rows();
        boolean enabled = d.enabled();
        Map<String, Object> s = new LinkedHashMap<>(d.settings());
        for (String scope : new String[]{"*", product == null ? "*" : product.name()}) {
            Row r = rows.get(scope + ":" + key);
            if (r == null) continue;
            enabled = r.enabled();
            s.putAll(r.settings());
        }
        return new Policy(key, enabled, s);
    }

    public record PolicyView(String key, String label, String help, String product, boolean enabled, Map<String, Object> settings,
                             boolean overridden, int version, Instant updatedAt, Map<String, Object> defaults) {}

    /** Everything the wizard shows for one scope (null product = global defaults). */
    public List<PolicyView> list(Sip.Product product) {
        Map<String, Row> rows = rows();
        List<PolicyView> out = new ArrayList<>();
        for (Def d : DEFAULTS) {
            Policy p = get(product, d.key());
            Row own = rows.get((product == null ? "*" : product.name()) + ":" + d.key());
            out.add(new PolicyView(d.key(), d.label(), d.help(), product == null ? null : product.name(), p.enabled(), p.settings(),
                    own != null, own == null ? 0 : own.version(), own == null ? null : own.updatedAt(), d.settings()));
        }
        return out;
    }

    /** Save an override (validated: only known settings, each with the default's type). Returns the new version. */
    public int save(Sip.Product product, String key, boolean enabled, Map<String, Object> settings, UUID by) {
        Def d = BY_KEY.get(key);
        if (d == null) throw ApiException.notFound("Policy");
        Map<String, Object> clean = validate(d, settings == null ? Map.of() : settings);
        String json;
        try { json = mapper.writeValueAsString(clean); } catch (Exception e) { throw ApiException.badRequest("Settings could not be saved."); }
        String scope = product == null ? null : product.name();
        Instant now = clock.instant();
        int updated = jdbc.update("update exi_security_policy set enabled = ?, value = ?, version = version + 1, updated_by = ?, updated_at = ? where coalesce(product, '*') = ? and key = ?",
                enabled, json, by, Timestamp.from(now), scope == null ? "*" : scope, key);
        if (updated == 0) {
            jdbc.update("insert into exi_security_policy (id, product, key, enabled, value, version, updated_by, updated_at) values (?,?,?,?,?,1,?,?)",
                    UUID.randomUUID(), scope, key, enabled, json, by, Timestamp.from(now));
        }
        cachedAt = Instant.EPOCH;
        Integer v = jdbc.queryForObject("select version from exi_security_policy where coalesce(product, '*') = ? and key = ?", Integer.class, scope == null ? "*" : scope, key);
        return v == null ? 1 : v;
    }

    /** Remove a product override (the product falls back to the global setting). */
    public boolean reset(Sip.Product product, String key) {
        if (!BY_KEY.containsKey(key)) throw ApiException.notFound("Policy");
        int n = jdbc.update("delete from exi_security_policy where coalesce(product, '*') = ? and key = ?", product == null ? "*" : product.name(), key);
        cachedAt = Instant.EPOCH;
        return n > 0;
    }

    /** Package-private for tests: keeps only known settings; numbers 0..1,000,000; lists of 2-letter codes; enums by default type. */
    static Map<String, Object> validate(Def d, Map<String, Object> in) {
        Map<String, Object> out = new LinkedHashMap<>();
        for (Map.Entry<String, Object> e : in.entrySet()) {
            Object def = d.settings().get(e.getKey());
            if (def == null) throw ApiException.badRequest("Unknown setting '" + e.getKey() + "' for " + d.label() + ".");
            Object v = e.getValue();
            if (def instanceof Number) {
                if (!(v instanceof Number n) || n.doubleValue() < 0 || n.doubleValue() > 1_000_000 || n.doubleValue() != Math.floor(n.doubleValue()))
                    throw ApiException.badRequest("'" + e.getKey() + "' must be a whole number from 0 to 1,000,000.");
                out.put(e.getKey(), n.intValue());
            } else if (def instanceof Boolean) {
                if (!(v instanceof Boolean)) throw ApiException.badRequest("'" + e.getKey() + "' must be true or false.");
                out.put(e.getKey(), v);
            } else if (def instanceof List<?>) {
                if (!(v instanceof List<?> l) || l.size() > 300) throw ApiException.badRequest("'" + e.getKey() + "' must be a list.");
                List<String> codes = new ArrayList<>();
                for (Object o : l) {
                    String c = String.valueOf(o).trim().toUpperCase(java.util.Locale.ROOT);
                    if (!c.matches("[A-Z]{2}")) throw ApiException.badRequest("Countries are 2-letter codes such as IN or AE.");
                    if (!codes.contains(c)) codes.add(c);
                }
                out.put(e.getKey(), codes);
            } else {
                String s = v == null ? "" : String.valueOf(v).trim().toUpperCase(java.util.Locale.ROOT);
                List<String> allowed = switch (e.getKey()) {
                    case "mode" -> d.key().equals("signup_countries") ? List.of("ALL", "ALLOW", "BLOCK") : List.of("OBSERVE", "ENFORCE");
                    case "sensitivity" -> List.of("LOW", "MEDIUM", "HIGH");
                    case "alertAdminsAtLeast" -> List.of("LOW", "MEDIUM", "HIGH", "CRITICAL");
                    default -> List.of();
                };
                if (!allowed.isEmpty() && !allowed.contains(s)) throw ApiException.badRequest("'" + e.getKey() + "' must be one of " + String.join(", ", allowed) + ".");
                out.put(e.getKey(), allowed.isEmpty() ? String.valueOf(v) : s);
            }
        }
        return out;
    }

    private Map<String, Row> rows() {
        Instant now = clock.instant();
        if (Duration.between(cachedAt, now).compareTo(TTL) < 0) return cache;
        Map<String, Row> m = new LinkedHashMap<>();
        jdbc.query("select product, key, enabled, value, version, updated_at from exi_security_policy", rs -> {
            Map<String, Object> s;
            try { s = mapper.readValue(rs.getString(4), new TypeReference<Map<String, Object>>() {}); } catch (Exception e) { s = Map.of(); }
            String scope = rs.getString(1) == null ? "*" : rs.getString(1);
            m.put(scope + ":" + rs.getString(2), new Row(rs.getString(1), rs.getString(2), rs.getBoolean(3), s, rs.getInt(5), rs.getTimestamp(6).toInstant()));
        });
        cache = m;
        cachedAt = now;
        return m;
    }

    private static Def def(String key, String label, String help, boolean enabled, Object... kv) {
        Map<String, Object> s = new LinkedHashMap<>();
        for (int i = 0; i < kv.length; i += 2) s.put((String) kv[i], kv[i + 1]);
        return new Def(key, label, help, enabled, java.util.Collections.unmodifiableMap(s));
    }
}
