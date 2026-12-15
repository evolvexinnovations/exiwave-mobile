package com.exiwave.assistant;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * 6 Dec (owner): who may use the Exi assistant, and how many prompts a day (V89).
 *
 * <ol>
 *   <li>A grant for the person's phone number wins: UNLIMITED (complete access), LIMITED (n a day) or BLOCKED.</li>
 *   <li>Otherwise, while the beta is on, each person is drawn once, at random, the first time they use Exi: about
 *       1 in {@code beta_one_in} (200) get Exi with {@code beta_daily_limit} prompts a day. The result is kept, so the
 *       same person always gets the same answer. Changing the odds re-draws only the people who weren't picked.</li>
 *   <li>With the beta off, everyone gets the server default (exiwave.assistant.daily-question-limit; 0 = no limit).</li>
 * </ol>
 * 13 Dec (owner): <b>group admins</b> - every admin (owner or admin) of a group with at least
 * {@code group_reward_min_members} (50) members gets Exi with {@code group_reward_daily_limit} (20) prompts a day (and
 * the usual 10 pictures) for {@code group_reward_days} (30) days, once per person. It runs to the end even if the
 * group shrinks. A grant still wins; a beta place with a bigger allowance keeps its bigger allowance.
 * Every Exi request counts — questions, music, YouTube, alarms, reminders, to-dos, pictures — and the count resets at
 * midnight India time (ExiQuestions). Owner-granted numbers don't use up beta places.
 */
@Component
public class ExiAccess {
    /** {@code dailyLimit} null = no limit. {@code reason}: why not allowed ("beta_full", "blocked"). */
    public record Decision(boolean allowed, Integer dailyLimit, String source, String reason) {
        static Decision unlimited(String source) { return new Decision(true, null, source, null); }
        static Decision limit(int n, String source) { return new Decision(true, n, source, null); }
        static Decision no(String reason) { return new Decision(false, 0, reason, reason); }
    }
    public record Settings(boolean betaEnabled, int betaOneIn, int betaDailyLimit) {}
    public record Grant(String phoneE164, String plan, Integer dailyLimit, String note) {}
    /** 13 Dec: the group-admin reward settings. */
    public record GroupReward(boolean enabled, int minMembers, int days, int dailyLimit) {}
    /** {@code drawn}: people drawn so far; {@code picked}: of those, how many have Exi; {@code removed}: taken away by an admin.
     *  {@code groupReward} / {@code groupRewardActive}: the group-admin reward and how many people have it right now. */
    public record Overview(Settings settings, int drawn, int picked, int removed, List<Grant> grants, GroupReward groupReward, int groupRewardActive) {}

    private final JdbcTemplate jdbc;
    private final int defaultLimit;
    private java.util.random.RandomGenerator random = new java.security.SecureRandom();
    /** Tests only: a predictable draw. */
    public void useRandom(java.util.random.RandomGenerator r) { this.random = r; }

    public ExiAccess(JdbcTemplate jdbc, @Value("${exiwave.assistant.daily-question-limit:20}") int defaultLimit) {
        this.jdbc = jdbc;
        this.defaultLimit = Math.max(0, defaultLimit);
    }

    /**
     * @param takeSeat true for a real Exi request (may take a beta place); false just to show the allowance.
     */
    public Decision decide(UUID userId, boolean takeSeat) {
        String phone = jdbc.query("select phone_e164 from app_user where id = ?", rs -> rs.next() ? rs.getString(1) : null, userId);
        if (phone != null) {
            List<Map<String, Object>> g = jdbc.queryForList("select plan, daily_limit from exi_access_grant where phone_e164 = ?", phone);
            if (!g.isEmpty()) {
                String plan = (String) g.get(0).get("plan");
                Number n = (Number) g.get(0).get("daily_limit");
                return switch (plan) {
                    case "UNLIMITED" -> Decision.unlimited("grant");
                    case "LIMITED" -> Decision.limit(n == null ? 1 : n.intValue(), "grant");
                    default -> Decision.no("blocked");
                };
            }
        }
        Decision base = decideWithoutReward(userId, takeSeat);
        Integer reward = activeRewardLimit(userId);
        if (reward == null) return base;
        // The better of the two: a bigger beta / default allowance (or no limit) stays; otherwise the reward applies.
        if (base.allowed() && (base.dailyLimit() == null || base.dailyLimit() >= reward)) return base;
        return Decision.limit(reward, "group_admin");
    }

    private Decision decideWithoutReward(UUID userId, boolean takeSeat) {
        Settings s = settings();
        if (!s.betaEnabled()) return defaultLimit == 0 ? Decision.unlimited("default") : Decision.limit(defaultLimit, "default");
        Boolean won = drawResult(userId);
        if (won == null) {
            if (!takeSeat) return Decision.limit(s.betaDailyLimit(), "beta_undrawn");   // not drawn yet: shown as open
            boolean lucky = draw(s.betaOneIn());
            jdbc.update("insert into exi_beta_seat (user_id, won) values (?, ?) on conflict (user_id) do nothing", userId, lucky);
            won = drawResult(userId);   // two requests at once: the first stored draw wins
        }
        if (Boolean.TRUE.equals(won)) return Decision.limit(s.betaDailyLimit(), "beta");
        Boolean byAdmin = jdbc.query("select set_by_admin from exi_beta_seat where user_id = ?", rs -> rs.next() ? rs.getBoolean(1) : null, userId);
        return Decision.no(Boolean.TRUE.equals(byAdmin) ? "beta_removed" : "beta_not_picked");
    }

    /**
     * 11 Dec (owner: "give unlimited image generation access for this number"): an UNLIMITED grant (Admin Console →
     * ExiWave App → Exi beta) also lifts the picture limit - see ExiImages.
     */
    public boolean hasUnlimitedGrant(UUID userId) {
        if (jdbc == null || userId == null) return false;
        Integer n = jdbc.queryForObject("select count(*) from exi_access_grant g join app_user u on u.phone_e164 = g.phone_e164 where u.id = ? and g.plan = 'UNLIMITED'",
                Integer.class, userId);
        return n != null && n > 0;
    }

    // ── group-admin reward (13 Dec) ─────────────────────────────────────────────────────────────────

    public GroupReward groupReward() {
        List<GroupReward> r = jdbc.query("select group_reward_enabled, group_reward_min_members, group_reward_days, group_reward_daily_limit from exi_access_settings where id = 1",
                (rs, i) -> new GroupReward(rs.getBoolean(1), rs.getInt(2), rs.getInt(3), rs.getInt(4)));
        return r.isEmpty() ? new GroupReward(true, 50, 30, 20) : r.get(0);
    }

    public void saveGroupReward(GroupReward g, UUID by) {
        if (g.minMembers() < 2 || g.minMembers() > 100_000 || g.days() < 1 || g.days() > 365 || g.dailyLimit() < 1 || g.dailyLimit() > 10_000)
            throw com.exiwave.common.error.ApiException.badRequest("Group size must be 2 to 100000, days 1 to 365 and the daily limit 1 to 10000.");
        jdbc.update("""
                update exi_access_settings set group_reward_enabled = ?, group_reward_min_members = ?, group_reward_days = ?,
                    group_reward_daily_limit = ?, updated_at = now(), updated_by = ? where id = 1""",
                g.enabled(), g.minMembers(), g.days(), g.dailyLimit(), by);
    }

    /**
     * The reward's daily limit while this person's free period runs, else null (also while the offer is turned off). A person who qualifies now (admin of a
     * big enough group, never rewarded before) gets their period started here - so it works even before the hourly job.
     */
    Integer activeRewardLimit(UUID userId) {
        GroupReward g = groupReward();
        if (g.enabled()) awardIfEligible(userId, g);   // turned off: nobody new, but people who have it keep it to the end
        Boolean active = jdbc.query("select ends_at > now() from exi_group_reward where user_id = ?", rs -> rs.next() ? rs.getBoolean(1) : null, userId);
        return Boolean.TRUE.equals(active) ? g.dailyLimit() : null;
    }

    /** Starts the free period of {@code userId} if they're an admin of a qualifying group and never had one. */
    boolean awardIfEligible(UUID userId, GroupReward g) {
        List<UUID> group = jdbc.query("""
                select m.group_id from group_member m join group_chat c on c.id = m.group_id
                 where m.user_id = ? and m.role in ('OWNER', 'ADMIN') and c.deleted_at is null
                   and (select count(*) from group_member x where x.group_id = m.group_id) >= ?
                   and not exists (select 1 from exi_group_reward r where r.user_id = m.user_id)
                 limit 1""", (rs, i) -> (UUID) rs.getObject(1), userId, g.minMembers());
        if (group.isEmpty()) return false;
        return jdbc.update("insert into exi_group_reward (user_id, group_id, starts_at, ends_at) values (?, ?, now(), now() + make_interval(days => ?)) on conflict (user_id) do nothing",
                userId, group.get(0), g.days()) == 1;
    }

    /** Every admin of every qualifying group who hasn't had a free period yet gets one (hourly job). Returns how many. */
    public int awardAllEligible() {
        GroupReward g = groupReward();
        if (!g.enabled()) return 0;
        return jdbc.update("""
                insert into exi_group_reward (user_id, group_id, starts_at, ends_at)
                select distinct on (m.user_id) m.user_id, m.group_id, now(), now() + make_interval(days => ?)
                  from group_member m join group_chat c on c.id = m.group_id
                 where m.role in ('OWNER', 'ADMIN') and c.deleted_at is null
                   and (select count(*) from group_member x where x.group_id = m.group_id) >= ?
                 order by m.user_id, m.joined_at
                on conflict (user_id) do nothing""", g.days(), g.minMembers());
    }

    /** People whose free period started but who haven't been told yet: user, group name, end. */
    public List<Map<String, Object>> rewardsToAnnounce(int max) {
        return jdbc.queryForList("""
                select r.user_id, coalesce(c.name, '') as group_name, r.ends_at from exi_group_reward r left join group_chat c on c.id = r.group_id
                 where not r.notified and r.ends_at > now() order by r.starts_at limit ?""", max);
    }

    /** Marks one announcement as sent; false if another instance already did (so nobody is told twice). */
    public boolean markAnnounced(UUID userId) {
        return jdbc.update("update exi_group_reward set notified = true where user_id = ? and not notified", userId) == 1;
    }

    /** About 1 in {@code oneIn} is picked. Package-private for tests. */
    public boolean draw(int oneIn) { return oneIn <= 1 || random.nextInt(oneIn) == 0; }

    private Boolean drawResult(UUID userId) {
        List<Boolean> r = jdbc.query("select won from exi_beta_seat where user_id = ?", (rs, i) -> rs.getBoolean(1), userId);
        return r.isEmpty() ? null : r.get(0);
    }


    public Settings settings() {
        List<Settings> s = jdbc.query("select beta_enabled, beta_one_in, beta_daily_limit from exi_access_settings where id = 1",
                (rs, i) -> new Settings(rs.getBoolean(1), rs.getInt(2), rs.getInt(3)));
        return s.isEmpty() ? new Settings(false, 1, Math.max(1, defaultLimit)) : s.get(0);
    }

    // ── admin (AppAdminService checks the role, reason and audit) ─────────────────────────────────────

    public Overview overview() {
        List<Grant> grants = jdbc.query("select phone_e164, plan, daily_limit, note from exi_access_grant order by created_at",
                (rs, i) -> new Grant(rs.getString(1), rs.getString(2), (Integer) rs.getObject(3), rs.getString(4)));
        Map<String, Object> c = jdbc.queryForMap("select count(*) as drawn, count(*) filter (where won) as picked, count(*) filter (where not won and set_by_admin) as removed from exi_beta_seat");
        Integer rewarded = jdbc.queryForObject("select count(*) from exi_group_reward where ends_at > now()", Integer.class);
        return new Overview(settings(), ((Number) c.get("drawn")).intValue(), ((Number) c.get("picked")).intValue(), ((Number) c.get("removed")).intValue(), grants,
                groupReward(), rewarded == null ? 0 : rewarded);
    }

    public void saveSettings(Settings s, UUID by) {
        if (s.betaOneIn() < 1 || s.betaOneIn() > 1_000_000 || s.betaDailyLimit() < 1 || s.betaDailyLimit() > 10_000)
            throw com.exiwave.common.error.ApiException.badRequest("Odds must be 1 in 1 to 1 in 1000000 and the daily limit 1 to 10000.");
        int oldOdds = settings().betaOneIn();
        jdbc.update("""
                insert into exi_access_settings (id, beta_enabled, beta_seats, beta_one_in, beta_daily_limit, updated_at, updated_by) values (1, ?, 0, ?, ?, now(), ?)
                on conflict (id) do update set beta_enabled = excluded.beta_enabled, beta_one_in = excluded.beta_one_in,
                    beta_daily_limit = excluded.beta_daily_limit, updated_at = now(), updated_by = excluded.updated_by""",
                s.betaEnabled(), s.betaOneIn(), s.betaDailyLimit(), by);
        // New odds: people who weren't picked get a fresh draw next time; people who were picked keep Exi.
        if (s.betaOneIn() != oldOdds) jdbc.update("delete from exi_beta_seat where not won and not set_by_admin");
    }

    // ── people in the beta (6 Dec: "whoever has Exi, super admin must be able to remove it") ─────────────

    /**
     * One page (50) of people who were drawn. {@code filter}: "picked" (have Exi), "removed" (taken away by an admin),
     * "not_picked", or anything else = all. {@code q}: part of a name, or a full phone number (matched exactly).
     * Phone numbers are shown masked (last 4 digits); prompts used today come from the daily counter.
     */
    public List<Map<String, Object>> people(String filter, String q, String phoneE164, java.time.LocalDate today, int page) {
        StringBuilder sql = new StringBuilder("""
                select s.user_id as "userId", u.display_name as "displayName", t.trust_id as "trustId",
                       right(coalesce(u.phone_e164, ''), 4) as "phoneLast4", s.won, s.set_by_admin as "setByAdmin",
                       s.joined_at as "drawnAt", s.changed_at as "changedAt",
                       coalesce((select case when qq.period_start = ? then qq.used else 0 end from exi_quota qq where qq.user_id = s.user_id and qq.kind = 'question'), 0) as "usedToday"
                  from exi_beta_seat s join app_user u on u.id = s.user_id left join exi_trust_identity t on t.user_id = s.user_id
                 where 1 = 1""");
        List<Object> args = new java.util.ArrayList<>();
        args.add(java.sql.Date.valueOf(today));
        switch (filter == null ? "" : filter) {
            case "picked" -> sql.append(" and s.won");
            case "removed" -> sql.append(" and not s.won and s.set_by_admin");
            case "not_picked" -> sql.append(" and not s.won and not s.set_by_admin");
            default -> { }
        }
        if (phoneE164 != null) { sql.append(" and u.phone_e164 = ?"); args.add(phoneE164); }
        else if (q != null && !q.isBlank()) {
            sql.append(" and (lower(u.display_name) like ? escape '\\' or t.trust_id = ?)");
            args.add("%" + q.trim().toLowerCase().replace("%", "").replace("_", "\\_") + "%");
            args.add(q.trim().toUpperCase());
        }
        sql.append(" order by coalesce(s.changed_at, s.joined_at) desc limit 51 offset ?");
        args.add(Math.max(0, Math.min(page, 10_000)) * 50);
        return jdbc.queryForList(sql.toString(), args.toArray());
    }

    /**
     * An admin gives or takes away someone's beta access. Kept for good (odds changes don't re-draw them).
     * @return false when this person isn't in the beta list (never used Exi) and {@code give} is false
     */
    public boolean setPicked(UUID userId, boolean give, UUID by) {
        int n = jdbc.update("""
                insert into exi_beta_seat (user_id, won, set_by_admin, changed_at, changed_by) values (?, ?, true, now(), ?)
                on conflict (user_id) do update set won = excluded.won, set_by_admin = true, changed_at = now(), changed_by = excluded.changed_by""",
                userId, give, by);
        return n == 1;
    }

    /** Is this account a person (not a business)? Package callers use it before giving access. */
    public boolean exists(UUID userId) {
        Integer n = jdbc.queryForObject("select count(*) from app_user where id = ?", Integer.class, userId);
        return n != null && n > 0;
    }

    /** @param phoneE164 already normalised to E.164 by the caller */
    public void grant(String phoneE164, String plan, Integer dailyLimit, String note, UUID by) {
        if (!List.of("UNLIMITED", "LIMITED", "BLOCKED").contains(plan))
            throw com.exiwave.common.error.ApiException.badRequest("Plan must be UNLIMITED, LIMITED or BLOCKED.");
        if ("LIMITED".equals(plan) && (dailyLimit == null || dailyLimit < 1 || dailyLimit > 10_000))
            throw com.exiwave.common.error.ApiException.badRequest("A LIMITED plan needs a daily limit from 1 to 10000.");
        jdbc.update("""
                insert into exi_access_grant (phone_e164, plan, daily_limit, note, updated_by) values (?, ?, ?, ?, ?)
                on conflict (phone_e164) do update set plan = excluded.plan, daily_limit = excluded.daily_limit,
                    note = excluded.note, updated_by = excluded.updated_by""",
                phoneE164, plan, "LIMITED".equals(plan) ? dailyLimit : null, note, by);
    }

    public boolean revoke(String phoneE164) { return jdbc.update("delete from exi_access_grant where phone_e164 = ?", phoneE164) == 1; }

    /** Account deletion: free the beta place. (Grants are per number and stay with the owner's list.) */
    public void erase(UUID userId) { jdbc.update("delete from exi_beta_seat where user_id = ?", userId); }

    static String notPickedMessage(String language) {
        String c = language == null ? "en" : language.toLowerCase();
        if (c.startsWith("hi")) return "Exi अभी शुरुआती बीटा में है और कुछ लोगों को ही, बिना किसी क्रम के, दिया जा रहा है। इस बार आपका नाम नहीं आया। जैसे ही हम इसे और लोगों के लिए खोलेंगे, आपको Exi मिल जाएगा। तब तक ExiWave की बाकी सब सुविधाएँ पहले जैसी काम करती हैं।";
        if (c.startsWith("te")) return "Exi ప్రస్తుతం ప్రారంభ బీటాలో ఉంది, కొంతమందికి మాత్రమే యాదృచ్ఛికంగా ఇస్తున్నాం. ఈసారి మీకు రాలేదు. మరింత మందికి తెరిచిన వెంటనే మీకు Exi వస్తుంది. అప్పటి వరకు ExiWaveలోని మిగతావన్నీ ఎప్పటిలాగే పనిచేస్తాయి.";
        if (c.startsWith("ta")) return "Exi இப்போது தொடக்க பீட்டாவில் உள்ளது, சிலருக்கு மட்டும் சீரற்ற முறையில் வழங்கப்படுகிறது. இந்த முறை உங்களுக்குக் கிடைக்கவில்லை. மேலும் பலருக்குத் திறந்தவுடன் உங்களுக்கு Exi கிடைக்கும். அதுவரை ExiWave-இன் மற்ற அனைத்தும் வழக்கம்போல் வேலை செய்யும்.";
        return "Exi is in an early beta, open to a small group of people picked at random. You weren't picked this time — you'll get Exi as soon as we open it to more people. Everything else in ExiWave works as usual.";
    }

    static String blockedMessage(String language) {
        String c = language == null ? "en" : language.toLowerCase();
        if (c.startsWith("hi")) return "इस खाते के लिए Exi उपलब्ध नहीं है।";
        if (c.startsWith("te")) return "ఈ ఖాతాకు Exi అందుబాటులో లేదు.";
        if (c.startsWith("ta")) return "இந்தக் கணக்கிற்கு Exi கிடைக்கவில்லை.";
        return "Exi isn't available for this account.";
    }
}
