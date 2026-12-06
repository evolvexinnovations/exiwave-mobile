package com.exiwave.identity;

import com.exiwave.common.events.DomainEvents;
import com.exiwave.common.security.TokenRevocationCheck;
import io.micrometer.core.instrument.MeterRegistry;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.time.Duration;
import java.util.UUID;

/**
 * Answers "is this access token still allowed to act?" on every request. Cached per session in
 * Redis for a short TTL so revocation propagates to every instance within seconds, without a DB
 * round-trip per request. Fails closed: if neither cache nor database can answer, the token is
 * rejected.
 */
@Service
public class SessionRevocationService implements TokenRevocationCheck {
    private static final Logger log = LoggerFactory.getLogger(SessionRevocationService.class);
    static final Duration CACHE_TTL = Duration.ofSeconds(45);

    private final AuthSessionRepository sessions;
    private final DeviceRepository devices;
    private final UserRepository users;
    private final StringRedisTemplate redis;
    private final Clock clock;
    private final MeterRegistry metrics;
    private final ApplicationEventPublisher events;

    public SessionRevocationService(AuthSessionRepository sessions, DeviceRepository devices, UserRepository users,
                                    StringRedisTemplate redis, Clock clock, MeterRegistry metrics, ApplicationEventPublisher events) {
        this.sessions = sessions;
        this.devices = devices;
        this.users = users;
        this.redis = redis;
        this.clock = clock;
        this.metrics = metrics;
        this.events = events;
    }

    @Override
    public boolean isActive(UUID userId, UUID sessionId, UUID deviceId) {
        String key = key(sessionId);
        try {
            String cached = redis.opsForValue().get(key);
            if ("1".equals(cached)) return true;
            if ("0".equals(cached)) return false;
        } catch (RuntimeException e) {
            metrics.counter("exiwave.auth.revocation_cache_failures").increment();
        }
        boolean active;
        try {
            active = sessions.findById(sessionId)
                    .filter(s -> s.getUserId().equals(userId) && s.getDeviceId().equals(deviceId) && s.isActive(clock.instant()))
                    .isPresent()
                    && devices.findById(deviceId).map(Device::isActive).orElse(false)
                    && users.findById(userId).map(User::isActive).orElse(false);
        } catch (RuntimeException e) {
            log.error("revocation check failed; denying request", e);
            metrics.counter("exiwave.auth.revocation_db_failures").increment();
            return false;
        }
        try {
            redis.opsForValue().set(key, active ? "1" : "0", CACHE_TTL);
        } catch (RuntimeException ignored) {
            // cache is an optimisation only
        }
        return active;
    }

    /**
     * Called after any revocation so the change is visible immediately on every instance, for both the
     * REST revocation cache (checked on every request) and — H-02 — any open WebSocket for this session,
     * which the realtime layer closes on receiving {@link DomainEvents.SessionRevoked}.
     */
    public void invalidate(AuthSession session) {
        try {
            redis.delete(key(session.getId()));
        } catch (RuntimeException e) {
            log.warn("could not invalidate session cache {}; revocation visible within {}s", session.getId(), CACHE_TTL.toSeconds());
        }
        events.publishEvent(new DomainEvents.SessionRevoked(session.getUserId(), session.getDeviceId(), session.getId(), session.getRevokeReason()));
    }

    public void invalidateAll(Iterable<AuthSession> list) {
        for (AuthSession s : list) invalidate(s);
    }

    private static String key(UUID sessionId) {
        return "sess:" + sessionId;
    }
}
