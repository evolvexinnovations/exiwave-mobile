package com.exiwave.identity;

import com.exiwave.common.audit.AuditService;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.ratelimit.RateLimiter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.identity.dto.UserDtos;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

/**
 * Usernames (WhatsApp): people can find and message you by @username without seeing your number.
 * 3–30 characters, a–z 0–9 dot and underscore, at least one letter, no leading/trailing or doubled
 * dots/underscores. Unique, case-insensitive.
 */
@Service
public class UsernameService {
    static final Pattern RULE = Pattern.compile("^(?=.{3,30}$)(?=.*[a-z])(?![._])(?!.*[._]{2})[a-z0-9._]+(?<![._])$");
    static final Set<String> RESERVED = Set.of("exiwave", "exi", "admin", "support", "help", "official", "security", "team", "root", "system");

    private final UserRepository users;
    private final ProfilePrivacyService privacy;
    private final RateLimiter rateLimiter;

    // 13 Dec (owner): businesses aren't launched yet. While the "Businesses in the app" switch is off a business account's
    // @username isn't found either. Optional so tests building this by hand still work.
    private com.exiwave.appadmin.FeatureSwitches features;
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    void setFeatureSwitches(com.exiwave.appadmin.FeatureSwitches features) { this.features = features; }
    private boolean businessesHidden() { return features != null && !features.isOn(com.exiwave.appadmin.FeatureSwitches.BUSINESSES); }
    private final AuditService audit;
    private final Clock clock;

    public UsernameService(UserRepository users, ProfilePrivacyService privacy, RateLimiter rateLimiter, AuditService audit, Clock clock) {
        this.users = users; this.privacy = privacy; this.rateLimiter = rateLimiter; this.audit = audit; this.clock = clock;
    }

    public static String normalize(String raw) {
        if (raw == null) return null;
        String u = raw.trim().toLowerCase(Locale.ROOT);
        return u.startsWith("@") ? u.substring(1) : u;
    }

    /** Why a name can't be used, or null when it can. */
    public static String problem(String u) {
        if (u == null || !RULE.matcher(u).matches()) return "Use 3–30 letters, numbers, dots or underscores, with at least one letter.";
        if (RESERVED.contains(u) || u.startsWith("exiwave")) return "That username is reserved.";
        return null;
    }

    @Transactional(readOnly = true)
    public boolean available(AuthenticatedUser me, String raw) {
        rateLimiter.check("username:check:" + me.userId(), 120, Duration.ofHours(1));
        String u = normalize(raw);
        if (problem(u) != null) return false;
        return users.findByUsername(u).map(x -> x.getId().equals(me.userId())).orElse(true);
    }

    @Transactional
    public String set(AuthenticatedUser me, String raw) {
        rateLimiter.check("username:set:" + me.userId(), 10, Duration.ofDays(1));
        User user = users.findById(me.userId()).orElseThrow(() -> ApiException.notFound("User"));
        if (raw == null || raw.isBlank()) { user.setUsername(null, clock.instant()); users.save(user); return null; }
        String u = normalize(raw);
        String why = problem(u);
        if (why != null) throw ApiException.badRequest(why);
        users.findByUsername(u).filter(x -> !x.getId().equals(me.userId())).ifPresent(x -> { throw ApiException.conflict("That username is taken."); });
        user.setUsername(u, clock.instant());
        users.save(user);
        audit.success(me.userId(), me.deviceId(), "USERNAME_SET", "user", me.userId().toString());
        return u;
    }

    @Transactional(readOnly = true)
    public UserDtos.UsernameProfile find(AuthenticatedUser me, String raw) {
        rateLimiter.check("username:find:" + me.userId(), 60, Duration.ofHours(1));
        String u = normalize(raw);
        User user = (u == null || problem(u) != null) ? null : users.findByUsername(u).orElse(null);
        if (user == null || user.getState() == UserState.DELETED || user.getState() == UserState.SUSPENDED) throw ApiException.notFound("Username");
        if (user.isBusiness() && businessesHidden()) throw ApiException.notFound("Username");
        UUID id = user.getId();
        return new UserDtos.UsernameProfile(id, user.getDisplayName(), user.getUsername(),
                privacy.canSeeAbout(id, me.userId()) ? user.getAbout() : null,
                privacy.canSeePhoto(id, me.userId()) ? user.getAvatarUpdatedAt() : null, user.getLanguages());
    }
}
