package com.exiwave.privacy;

import com.exiwave.common.audit.AuditService;
import com.exiwave.common.error.ApiException;
import com.exiwave.common.error.ErrorCode;
import com.exiwave.common.events.DomainEvents;
import com.exiwave.common.lifecycle.AccountDataEraser;
import com.exiwave.common.lifecycle.AccountDataExporter;
import com.exiwave.common.security.AuthenticatedUser;
import com.exiwave.identity.UserService;
import com.exiwave.privacy.dto.PrivacyDtos.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.micrometer.core.instrument.MeterRegistry;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.context.event.EventListener;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

import java.time.Clock;
import java.time.DateTimeException;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Owns the communication policy and its snapshot cache. Every mutation bumps the policy version,
 * evicts the Redis snapshot and publishes {@link DomainEvents.PolicyChanged} after commit so the
 * user's other devices re-sync and every instance drops its copy.
 */
@Service
public class PolicyService implements AccountDataEraser, AccountDataExporter {
    private static final Logger log = LoggerFactory.getLogger(PolicyService.class);
    static final Duration CACHE_TTL = Duration.ofMinutes(5);
    private static final int MAX_PERSON_RULES = 2000;

    private final PolicyRepositories.Policies policies;
    private final PolicyRepositories.PersonRules rules;
    private final PolicyRepositories.Windows windows;
    private final PolicyRepositories.Overrides overrides;
    private final UserService users;
    private final StringRedisTemplate redis;
    private final ObjectMapper mapper;
    private final ApplicationEventPublisher events;
    private final AuditService audit;
    private final Clock clock;
    private final MeterRegistry metrics;

    public PolicyService(PolicyRepositories.Policies policies, PolicyRepositories.PersonRules rules,
                         PolicyRepositories.Windows windows, PolicyRepositories.Overrides overrides, UserService users,
                         StringRedisTemplate redis, ObjectMapper mapper, ApplicationEventPublisher events, AuditService audit,
                         Clock clock, MeterRegistry metrics) {
        this.policies = policies;
        this.rules = rules;
        this.windows = windows;
        this.overrides = overrides;
        this.users = users;
        this.redis = redis;
        this.mapper = mapper;
        this.events = events;
        this.audit = audit;
        this.clock = clock;
        this.metrics = metrics;
    }

    // ------------------------------------------------------------------ snapshot

    /** Cached snapshot; falls back to the database when Redis is unavailable. Never returns null. */
    @Transactional(readOnly = true)
    public PolicySnapshot snapshot(UUID userId) {
        String key = cacheKey(userId);
        try {
            String json = redis.opsForValue().get(key);
            if (json != null) {
                metrics.counter("exiwave.policy.cache", "result", "hit").increment();
                return mapper.readValue(json, PolicySnapshot.class);
            }
        } catch (Exception e) {
            metrics.counter("exiwave.policy.cache", "result", "error").increment();
        }
        metrics.counter("exiwave.policy.cache", "result", "miss").increment();
        PolicySnapshot snap = loadSnapshot(userId);
        try {
            redis.opsForValue().set(key, mapper.writeValueAsString(snap), CACHE_TTL);
        } catch (Exception ignored) {
            // cache is best-effort
        }
        return snap;
    }

    PolicySnapshot loadSnapshot(UUID userId) {
        Instant now = clock.instant();
        CommunicationPolicy p = policies.findById(userId).orElse(null);
        if (p == null) return PolicySnapshot.defaults(userId);
        List<PolicySnapshot.PersonRule> pr = rules.findByUserId(userId).stream()
                .map(r -> new PolicySnapshot.PersonRule(r.getSubjectUserId(), r.getChannel(), r.isAllow(), r.isBypassSchedule(), r.isBypassQuietHours(), r.getWindowStart(), r.getWindowEnd()))
                .toList();
        List<PolicySnapshot.ScheduleWindow> ws = windows.findByUserId(userId).stream()
                .map(w -> new PolicySnapshot.ScheduleWindow(w.getChannel(), w.getDayOfWeek(), w.getStartTime(), w.getEndTime())).toList();
        List<PolicySnapshot.TemporaryOverride> os = overrides.findByUserIdAndUntilAfter(userId, now).stream()
                .map(o -> new PolicySnapshot.TemporaryOverride(o.getId(), o.getChannel(), o.getMode(), o.getUntil())).toList();
        List<PolicySnapshot.TimerRule> tr = new ArrayList<>(2);
        if (p.getCallTimerStart() != null && p.getCallTimerEnd() != null) tr.add(new PolicySnapshot.TimerRule(Channel.CALL, p.getCallTimerStart(), p.getCallTimerEnd()));
        if (p.getMessageTimerStart() != null && p.getMessageTimerEnd() != null) tr.add(new PolicySnapshot.TimerRule(Channel.MESSAGE, p.getMessageTimerStart(), p.getMessageTimerEnd()));
        return new PolicySnapshot(userId, p.getVersion(), p.getCallBase(), p.getMessageBase(), p.getUnknownContactMode(),
                p.isCallScheduleEnabled(), p.isMessageScheduleEnabled(), p.isQuietHoursEnabled(), p.getQuietStart(), p.getQuietEnd(),
                p.isDndEnabled(), p.getDndUntil(), p.getTimezone(), p.isReadReceiptsEnabled(), pr, ws, os, List.copyOf(tr));
    }

    public void evict(UUID userId) {
        try {
            redis.delete(cacheKey(userId));
        } catch (RuntimeException e) {
            log.warn("policy cache evict failed for {}; stale for at most {}s", userId, CACHE_TTL.toSeconds());
        }
    }

    /** Blocks live in the contacts domain but are part of the effective policy: evict on change. */
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    public void onPolicyChanged(DomainEvents.PolicyChanged e) {
        evict(e.userId());
    }

    private static String cacheKey(UUID userId) {
        return "policy:" + userId;
    }

    // ------------------------------------------------------------------ views and mutations

    @Transactional(readOnly = true)
    public PolicyView view(AuthenticatedUser me) {
        return toView(me.userId(), loadSnapshot(me.userId()), policies.findById(me.userId()).map(CommunicationPolicy::getUpdatedAt).orElse(null));
    }

    @Transactional
    public PolicyView update(AuthenticatedUser me, UpdatePolicy req) {
        CommunicationPolicy p = getOrCreate(me.userId());
        if (req.expectedVersion() != null && req.expectedVersion() != p.getVersion()) {
            throw new ApiException(ErrorCode.CONFLICT, "Your privacy settings were changed on another device. Refresh and try again.");
        }
        if (req.timezone() != null) {
            try { ZoneId.of(req.timezone()); } catch (DateTimeException e) { throw ApiException.badRequest("Unknown timezone."); }
        }
        if (Boolean.TRUE.equals(req.quietHoursEnabled()) && (coalesce(req.quietStart(), p.getQuietStart()) == null
                || coalesce(req.quietEnd(), p.getQuietEnd()) == null)) {
            throw ApiException.badRequest("Quiet hours need a start and end time.");
        }
        p.apply(req.callBase(), req.messageBase(), req.unknownContactMode(), req.callScheduleEnabled(), req.messageScheduleEnabled(),
                req.quietHoursEnabled(), req.quietStart(), req.quietEnd(), req.dndEnabled(), req.dndUntil(), req.timezone(),
                req.readReceiptsEnabled(), clock.instant());
        policies.save(p);
        changed(me, p, "POLICY_UPDATED");
        return view(me);
    }

    @Transactional
    public PolicyView replaceSchedule(AuthenticatedUser me, Channel channel, ReplaceSchedule req) {
        CommunicationPolicy p = getOrCreate(me.userId());
        windows.deleteByUserIdAndChannel(me.userId(), channel);
        for (WindowView w : req.windows()) {
            windows.save(new PolicyScheduleWindow(me.userId(), channel, w.dayOfWeek(), w.start(), w.end()));
        }
        p.bump(clock.instant());
        policies.save(p);
        changed(me, p, "POLICY_SCHEDULE_UPDATED");
        return view(me);
    }

    @Transactional
    public PolicyView setPersonRule(AuthenticatedUser me, UUID subjectUserId, SetPersonRule req) {
        if (subjectUserId.equals(me.userId())) throw ApiException.badRequest("You cannot set a rule for yourself.");
        if (!users.existsActive(subjectUserId)) throw ApiException.notFound("User");
        CommunicationPolicy p = getOrCreate(me.userId());
        PolicyPersonRule r = rules.findByUserIdAndSubjectUserIdAndChannel(me.userId(), subjectUserId, req.channel()).orElseGet(() -> {
            if (rules.countByUserId(me.userId()) >= MAX_PERSON_RULES) throw ApiException.badRequest("Too many person rules.");
            return new PolicyPersonRule(me.userId(), subjectUserId, req.channel(), clock.instant());
        });
        r.set(req.allow(), req.bypassSchedule(), req.bypassQuietHours(), req.windowStart(), req.windowEnd());
        rules.save(r);
        p.bump(clock.instant());
        policies.save(p);
        changed(me, p, "POLICY_PERSON_RULE_SET");
        return view(me);
    }

    @Transactional
    public PolicyView removePersonRule(AuthenticatedUser me, UUID subjectUserId, Channel channel) {
        CommunicationPolicy p = getOrCreate(me.userId());
        rules.findByUserIdAndSubjectUserIdAndChannel(me.userId(), subjectUserId, channel).ifPresent(rules::delete);
        p.bump(clock.instant());
        policies.save(p);
        changed(me, p, "POLICY_PERSON_RULE_REMOVED");
        return view(me);
    }

    // ------------------------------------------------------------------ Timer Rules (12 Dec)

    /** A start a little in the past is "now" (the picker's minute, a slow network); further back is refused. */
    static final Duration TIMER_START_GRACE = Duration.ofMinutes(2);
    static final Duration TIMER_MAX_LENGTH = Duration.ofDays(90);
    static final Duration TIMER_MAX_AHEAD = Duration.ofDays(365);

    /**
     * Sets the Timer Rule of a channel: from {@code startsAt} until {@code endsAt}, one-to-one calls / messages to this
     * user are held off. Validated against the server clock (the phone's clock or timezone can't move it).
     */
    @Transactional
    public PolicyView setTimerRule(AuthenticatedUser me, Channel channel, SetTimerRule req) {
        if (channel != Channel.CALL && channel != Channel.MESSAGE) throw ApiException.badRequest("Timer rules are for calls or messages.");
        Instant now = clock.instant();
        Instant start = req.startsAt().truncatedTo(java.time.temporal.ChronoUnit.SECONDS);
        Instant end = req.endsAt().truncatedTo(java.time.temporal.ChronoUnit.SECONDS);
        if (start.isBefore(now.minus(TIMER_START_GRACE))) throw ApiException.badRequest("The start time has already passed. Pick a time from now on.");
        if (start.isBefore(now)) start = now;
        if (!end.isAfter(start)) throw ApiException.badRequest("The end time must be after the start time.");
        if (!end.isAfter(now)) throw ApiException.badRequest("The end time has already passed.");
        if (start.isAfter(now.plus(TIMER_MAX_AHEAD))) throw ApiException.badRequest("A timer rule can start at most a year from now.");
        if (Duration.between(start, end).compareTo(TIMER_MAX_LENGTH) > 0) throw ApiException.badRequest("A timer rule can last at most 90 days.");
        CommunicationPolicy p = getOrCreate(me.userId());
        p.setTimer(channel, start, end, now);
        policies.save(p);
        log.info("timer rule set user={} channel={} start={} end={}", me.userId(), channel, start, end);
        changed(me, p, "POLICY_TIMER_SET");
        return view(me);
    }

    /** Turns a channel's Timer Rule off (also removes an expired one from the list). */
    @Transactional
    public PolicyView clearTimerRule(AuthenticatedUser me, Channel channel) {
        if (channel != Channel.CALL && channel != Channel.MESSAGE) throw ApiException.badRequest("Timer rules are for calls or messages.");
        CommunicationPolicy p = getOrCreate(me.userId());
        p.setTimer(channel, null, null, clock.instant());
        policies.save(p);
        log.info("timer rule cleared user={} channel={}", me.userId(), channel);
        changed(me, p, "POLICY_TIMER_CLEARED");
        return view(me);
    }

    @Transactional
    public PolicyView createOverride(AuthenticatedUser me, CreateOverride req) {
        Instant now = clock.instant();
        if (req.until().isAfter(now.plus(Duration.ofDays(31)))) throw ApiException.badRequest("Overrides may last at most 31 days.");
        CommunicationPolicy p = getOrCreate(me.userId());
        // One active override per channel: replace.
        overrides.findByUserIdAndUntilAfter(me.userId(), now).stream().filter(o -> o.getChannel() == req.channel()).forEach(overrides::delete);
        overrides.save(new PolicyOverride(me.userId(), req.channel(), req.mode(), req.until(), now));
        p.bump(now);
        policies.save(p);
        changed(me, p, "POLICY_OVERRIDE_CREATED");
        return view(me);
    }

    @Transactional
    public PolicyView deleteOverride(AuthenticatedUser me, UUID id) {
        CommunicationPolicy p = getOrCreate(me.userId());
        overrides.findByIdAndUserId(id, me.userId()).ifPresent(overrides::delete);
        p.bump(clock.instant());
        policies.save(p);
        changed(me, p, "POLICY_OVERRIDE_DELETED");
        return view(me);
    }

    private void changed(AuthenticatedUser me, CommunicationPolicy p, String action) {
        audit.success(me.userId(), me.deviceId(), action, "policy", String.valueOf(p.getVersion()));
        metrics.counter("exiwave.policy.changed").increment();
        events.publishEvent(new DomainEvents.PolicyChanged(me.userId(), p.getVersion()));
    }

    private CommunicationPolicy getOrCreate(UUID userId) {
        return policies.findById(userId).orElseGet(() -> policies.save(new CommunicationPolicy(userId, clock.instant())));
    }

    private static <T> T coalesce(T a, T b) {
        return a != null ? a : b;
    }

    private PolicyView toView(UUID userId, PolicySnapshot s, Instant updatedAt) {
        return new PolicyView(s.version(), s.callBase(), s.messageBase(), s.unknownContactMode(), s.callScheduleEnabled(),
                s.messageScheduleEnabled(), s.quietHoursEnabled(), s.quietStart(), s.quietEnd(), s.dndEnabled(), s.dndUntil(),
                s.timezone(), s.readReceiptsEnabled(),
                s.personRules().stream().map(r -> new PersonRuleView(r.subjectUserId(), r.channel(), r.allow(), r.bypassSchedule(), r.bypassQuietHours(), r.windowStart(), r.windowEnd())).toList(),
                s.windows().stream().map(w -> new WindowView(w.channel(), w.dayOfWeek(), w.start(), w.end())).toList(),
                s.overrides().stream().map(o -> new OverrideView(o.id(), o.channel(), o.mode(), o.until())).toList(),
                updatedAt, timerViews(s), clock.instant());
    }

    private List<TimerRuleView> timerViews(PolicySnapshot s) {
        Instant now = clock.instant();
        return s.timerRules() == null ? List.of() : s.timerRules().stream()
                .map(r -> new TimerRuleView(r.channel(), r.start(), r.end(), r.status(now))).toList();
    }

    // ------------------------------------------------------------------ lifecycle

    @Override
    public String domain() { return "privacy"; }

    @Override
    public void eraseUserData(UUID userId) {
        rules.deleteAllInvolving(userId);
        windows.deleteByUserId(userId);
        overrides.deleteByUserId(userId);
        policies.deleteById(userId);
        evict(userId);
    }

    @Override
    public Object exportUserData(UUID userId) {
        return Map.of("policy", toView(userId, loadSnapshot(userId), null));
    }
}
